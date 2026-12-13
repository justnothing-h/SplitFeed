-- ============================================================================
-- Outlays Phase 9:
-- 1. Monthly Payment Settlement Reminders (15 / month + custom message)
-- 2. Two-Step Verification for Per-Member Split Settlements
-- 3. Auto-Add Mutual Friends Introduced in Shared Entries + Name Sync
-- 4. Full Registered User Directory Sorted by Account Creation Date
-- ============================================================================

begin;

-- 1. Allow 'reminder' notifications & add partial index for fast monthly quota checks
alter table public.expense_notifications
  drop constraint if exists expense_notifications_action_check;

alter table public.expense_notifications
  add constraint expense_notifications_action_check
  check (action in ('created', 'edited', 'deleted', 'settled', 'reminder'));

create index if not exists idx_notif_actor_reminders
  on public.expense_notifications (actor_user_id, created_at desc)
  where action = 'reminder';

-- 2. Sync profile display_name / avatar edits to linked friends rows
create or replace function public.sync_profile_to_friends()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.friends f
     set name = new.display_name,
         avatar_id = new.avatar_id,
         accent_color = new.accent_color
   where f.linked_user_id = new.id
     and (
       f.name is distinct from new.display_name
       or f.avatar_id is distinct from new.avatar_id
       or f.accent_color is distinct from new.accent_color
     );
  return new;
end;
$$;

revoke execute on function public.sync_profile_to_friends() from public, anon, authenticated;

drop trigger if exists trg_profiles_sync_friend_name on public.profiles;
create trigger trg_profiles_sync_friend_name
  after update of display_name, avatar_id, accent_color on public.profiles
  for each row execute procedure public.sync_profile_to_friends();

-- Backfill existing stale friend names from profiles
update public.friends f
   set name = p.display_name,
       avatar_id = p.avatar_id,
       accent_color = p.accent_color
  from public.profiles p
 where f.linked_user_id = p.id
   and (
     f.name is distinct from p.display_name
     or f.avatar_id is distinct from p.avatar_id
     or f.accent_color is distinct from p.accent_color
   );

-- 3. Safe helper to auto-link two registered users as friends
create or replace function public.ensure_friend_link(
  p_owner_uid uuid,
  p_linked_uid uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prof public.profiles%rowtype;
begin
  if p_owner_uid is null or p_linked_uid is null or p_owner_uid = p_linked_uid then
    return;
  end if;

  if exists (
    select 1 from public.friends f
    where f.owner_id = p_owner_uid and f.linked_user_id = p_linked_uid
  ) then
    return;
  end if;

  select * into v_prof from public.profiles where id = p_linked_uid;
  if not found then
    return;
  end if;

  insert into public.friends (
    owner_id, name, contact_value,
    normalized_phone, normalized_email, normalized_handle,
    avatar_id, accent_color, linked_user_id
  ) values (
    p_owner_uid,
    v_prof.display_name,
    coalesce(v_prof.handle, v_prof.email, v_prof.phone, '@friend'),
    v_prof.normalized_phone,
    v_prof.normalized_email,
    v_prof.normalized_handle,
    v_prof.avatar_id,
    v_prof.accent_color,
    v_prof.id
  )
  on conflict do nothing;
end;
$$;

revoke execute on function public.ensure_friend_link(uuid, uuid) from public, anon, authenticated;

-- 4. Directory RPC returning ALL onboarded users sorted by account creation date ascending
drop function if exists public.search_registered_users_v2(text);

create or replace function public.search_registered_users_v2(p_query text default '')
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_id text,
  avatar_url text,
  accent_color text,
  contact_hint text,
  already_added boolean,
  created_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  with q as (
    select
      btrim(coalesce(p_query, '')) as raw,
      public.normalize_handle(p_query) as norm_h,
      public.normalize_email(p_query) as norm_e,
      public.normalize_phone(p_query) as norm_p
  )
  select
    p.id as user_id,
    p.display_name,
    coalesce(p.handle, '@' || coalesce(p.normalized_handle, 'user')) as handle,
    p.avatar_id,
    p.avatar_url,
    p.accent_color,
    coalesce(p.handle, p.email, p.phone, '') as contact_hint,
    exists (
      select 1 from public.friends f
      where f.owner_id = (select auth.uid())
        and f.linked_user_id = p.id
    ) as already_added,
    p.created_at
  from public.profiles p, q
  where p.id <> (select auth.uid())
    and p.onboarded = true
    and (
      q.raw = ''
      or p.display_name ilike '%' || q.raw || '%'
      or (q.norm_h is not null and p.normalized_handle ilike '%' || q.norm_h || '%')
      or (q.norm_e is not null and p.normalized_email = q.norm_e)
      or (q.norm_p is not null and length(q.norm_p) >= 6 and p.normalized_phone = q.norm_p)
    )
  order by p.created_at asc, p.id asc;
$$;

revoke execute on function public.search_registered_users_v2(text) from public, anon;
grant execute on function public.search_registered_users_v2(text) to authenticated;

-- 5. Monthly Reminder Quota (15 per month) & Settlement Notify RPC
create or replace function public.get_monthly_reminder_quota()
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_month_start_utc timestamptz;
  v_used integer := 0;
  v_limit integer := 15;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_month_start_utc := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';

  select count(*)::integer into v_used
  from public.expense_notifications n
  where n.actor_user_id = v_uid
    and n.action = 'reminder'
    and n.created_at >= v_month_start_utc;

  return jsonb_build_object(
    'used', v_used,
    'remaining', greatest(0, v_limit - v_used),
    'limit', v_limit
  );
end;
$$;

revoke execute on function public.get_monthly_reminder_quota() from public, anon;
grant execute on function public.get_monthly_reminder_quota() to authenticated;

create or replace function public.send_settlement_reminder(
  p_friend_id uuid,
  p_custom_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_friend public.friends%rowtype;
  v_actor_name text;
  v_month_start_utc timestamptz;
  v_used integer := 0;
  v_limit integer := 15;
  v_split_net integer := 0;
  v_settle_net integer := 0;
  v_bilateral_net integer := 0;
  v_trimmed text;
  v_message text;
  v_notif_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext('reminder:' || v_uid::text));

  select * into v_friend
  from public.friends f
  where f.id = p_friend_id
    and f.owner_id = v_uid;

  if not found then
    raise exception 'Friend not found';
  end if;

  if v_friend.linked_user_id is null then
    raise exception 'This friend has not joined Outlays yet.';
  end if;

  if v_friend.linked_user_id = v_uid then
    raise exception 'Cannot send a reminder to yourself.';
  end if;

  v_month_start_utc := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';

  select count(*)::integer into v_used
  from public.expense_notifications n
  where n.actor_user_id = v_uid
    and n.action = 'reminder'
    and n.created_at >= v_month_start_utc;

  if v_used >= v_limit then
    raise exception 'Monthly limit reached (%/% payment reminders used this month).', v_used, v_limit;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p
  where p.id = v_uid;

  select coalesce(sum(
    case
      when e.paid_by_user_id = v_uid and s.user_id = v_friend.linked_user_id then s.amount_paise
      when e.paid_by_user_id = v_friend.linked_user_id and s.user_id = v_uid then -s.amount_paise
      else 0
    end
  ), 0) into v_split_net
  from public.expense_splits s
  join public.expenses e on e.id = s.expense_id
  where e.expense_type = 'split'
    and coalesce(e.verification_status, 'verified') = 'verified'
    and s.is_settled = false;

  select coalesce(sum(
    case
      when e.paid_by_user_id = v_friend.linked_user_id and e.recipient_user_id = v_uid then -e.total_paise
      when e.paid_by_user_id = v_uid and e.recipient_user_id = v_friend.linked_user_id then e.total_paise
      else 0
    end
  ), 0) into v_settle_net
  from public.expenses e
  where e.expense_type = 'settlement'
    and coalesce(e.verification_status, 'verified') = 'verified';

  v_bilateral_net := v_split_net + v_settle_net;
  v_trimmed := left(nullif(btrim(coalesce(p_custom_message, '')), ''), 280);

  if v_trimmed is not null then
    v_message := v_actor_name || ': ' || v_trimmed;
  elsif v_bilateral_net > 0 then
    v_message := v_actor_name || ' sent a settlement reminder for ' || public.format_paise_inr(v_bilateral_net) || '.';
  else
    v_message := v_actor_name || ' sent a payment settlement reminder on Outlays.';
  end if;

  insert into public.expense_notifications (
    recipient_user_id,
    actor_user_id,
    actor_name,
    expense_id,
    audit_log_id,
    action,
    title,
    message,
    amount_paise
  ) values (
    v_friend.linked_user_id,
    v_uid,
    v_actor_name,
    null,
    null,
    'reminder',
    'Settlement Reminder',
    v_message,
    abs(v_bilateral_net)
  )
  returning id into v_notif_id;

  return jsonb_build_object(
    'notification_id', v_notif_id,
    'used', v_used + 1,
    'remaining', greatest(0, v_limit - (v_used + 1)),
    'limit', v_limit
  );
end;
$$;

revoke execute on function public.send_settlement_reminder(uuid, text) from public, anon;
grant execute on function public.send_settlement_reminder(uuid, text) to authenticated;

-- 6. Upgrade create_expense_with_splits to auto-add any newly introduced participants as friends
create or replace function public.create_expense_with_splits(
  p_title text,
  p_category text,
  p_expense_type text,
  p_expense_date date,
  p_expense_time text,
  p_total_paise integer,
  p_split_mode text,
  p_paid_by_is_you boolean,
  p_paid_by_friend_id uuid default null,
  p_recipient_is_you boolean default null,
  p_recipient_friend_id uuid default null,
  p_splits jsonb default '[]'::jsonb,
  p_expense_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_expense_id uuid;
  v_paid_by_user_id uuid;
  v_recipient_user_id uuid;
  v_split_sum integer := 0;
  v_item jsonb;
  v_item_is_you boolean;
  v_item_friend_id uuid;
  v_item_user_id uuid;
  v_item_amount integer;
  v_old_type text;
  v_actor_name text;
  v_summary text;
  v_audit_id uuid;
  v_time_label text;
  v_target_uid uuid;
  v_awaiting uuid[] := '{}';
  v_participants uuid[] := '{}';
  v_u1 uuid;
  v_u2 uuid;
  v_status text := 'verified';
  v_locked boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_total_paise is null or p_total_paise <= 0 then
    raise exception 'total_paise must be positive';
  end if;

  if p_expense_type not in ('solo', 'split', 'settlement') then
    raise exception 'Invalid expense_type: %', p_expense_type;
  end if;

  if p_expense_date is null or p_expense_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Future dates are not accepted for expenses or splits.';
  end if;

  if p_expense_type <> 'settlement' then
    select coalesce(sum((elem ->> 'amount_paise')::integer), 0)
    into v_split_sum
    from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb)) as elem;

    if v_split_sum <> p_total_paise then
      raise exception 'Split sum (%) does not match total_paise (%)', v_split_sum, p_total_paise;
    end if;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p where p.id = v_uid;

  v_time_label := coalesce(
    nullif(btrim(p_expense_time), ''),
    to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM')
  );

  if p_paid_by_is_you then
    v_paid_by_user_id := v_uid;
  elsif p_paid_by_friend_id is not null then
    select f.linked_user_id into v_paid_by_user_id
    from public.friends f where f.id = p_paid_by_friend_id;
  end if;

  if p_recipient_is_you is true then
    v_recipient_user_id := v_uid;
  elsif p_recipient_friend_id is not null then
    select f.linked_user_id into v_recipient_user_id
    from public.friends f where f.id = p_recipient_friend_id;
  end if;

  if p_expense_id is not null then
    select e.expense_type into v_old_type
    from public.expenses e
    where e.id = p_expense_id and e.created_by = v_uid;

    if not found then
      raise exception 'Entry not found or access denied';
    end if;
    if v_old_type <> 'solo' or p_expense_type <> 'solo' then
      raise exception 'Shared entries cannot be edited after creation.';
    end if;

    update public.expenses
    set
      title = btrim(p_title),
      note = nullif(btrim(coalesce(p_note, '')), ''),
      category = p_category,
      expense_date = p_expense_date,
      expense_time = p_expense_time,
      total_paise = p_total_paise,
      split_mode = p_split_mode
    where id = p_expense_id
    returning id into v_expense_id;

    delete from public.expense_splits where expense_id = v_expense_id;
  else
    insert into public.expenses (
      created_by, title, note, category, expense_type, expense_date, expense_time,
      total_paise, split_mode,
      paid_by_user_id, paid_by_friend_id,
      recipient_user_id, recipient_friend_id,
      verification_status, verified_by_user_ids, is_locked
    ) values (
      v_uid, btrim(p_title), nullif(btrim(coalesce(p_note, '')), ''), p_category, p_expense_type, p_expense_date, p_expense_time,
      p_total_paise, p_split_mode,
      v_paid_by_user_id, case when p_paid_by_is_you then null else p_paid_by_friend_id end,
      v_recipient_user_id, case when p_recipient_is_you is true then null else p_recipient_friend_id end,
      case when p_expense_type = 'split' then 'pending' else 'verified' end,
      array[v_uid],
      case when p_expense_type = 'settlement' then true else false end
    )
    returning id into v_expense_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb))
  loop
    v_item_is_you := coalesce((v_item ->> 'is_you')::boolean, false);
    v_item_friend_id := nullif(v_item ->> 'friend_id', '')::uuid;
    v_item_amount := (v_item ->> 'amount_paise')::integer;

    if v_item_is_you then
      v_item_user_id := v_uid;
      v_item_friend_id := null;
    else
      v_item_user_id := null;
      if v_item_friend_id is not null then
        select f.linked_user_id into v_item_user_id
        from public.friends f where f.id = v_item_friend_id;
      end if;
    end if;

    insert into public.expense_splits (expense_id, user_id, friend_id, amount_paise)
    values (v_expense_id, v_item_user_id, v_item_friend_id, v_item_amount);
  end loop;

  -- Automatically connect all co-participants of this entry in friends lists
  select coalesce(array_agg(distinct u_id), '{}')
  into v_participants
  from (
    select v_uid as u_id
    union all
    select v_paid_by_user_id as u_id
    union all
    select v_recipient_user_id as u_id
    union all
    select s.user_id as u_id from public.expense_splits s where s.expense_id = v_expense_id
  ) pts
  where u_id is not null;

  foreach v_u1 in array v_participants
  loop
    foreach v_u2 in array v_participants
    loop
      if v_u1 <> v_u2 then
        perform public.ensure_friend_link(v_u1, v_u2);
      end if;
    end loop;
  end loop;

  if p_expense_type = 'split' then
    select coalesce(array_agg(distinct u_id), '{}')
    into v_awaiting
    from (
      select s.user_id as u_id from public.expense_splits s where s.expense_id = v_expense_id and s.user_id is not null
      union
      select v_paid_by_user_id as u_id
    ) p
    where u_id is not null and u_id <> v_uid;

    if array_length(v_awaiting, 1) is null or array_length(v_awaiting, 1) = 0 then
      v_status := 'verified';
      v_locked := true;
    else
      v_status := 'pending';
      v_locked := false;
    end if;

    update public.expenses
       set awaiting_user_ids = v_awaiting,
           verification_status = v_status,
           is_locked = v_locked
     where id = v_expense_id;

    v_summary := 'Added by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') • ' || v_time_label;

    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, old_total_paise, new_total_paise
    ) values (
      v_expense_id, v_expense_id, v_uid, v_actor_name,
      'created', v_summary, null, p_total_paise
    )
    returning id into v_audit_id;

    foreach v_target_uid in array v_awaiting
    loop
      insert into public.expense_notifications (
        recipient_user_id, actor_user_id, actor_name,
        expense_id, audit_log_id, action, title, message, amount_paise
      ) values (
        v_target_uid, v_uid, v_actor_name,
        v_expense_id, v_audit_id, 'created',
        'Verify Entry',
        v_actor_name || ' added "' || btrim(p_title) || '" (' || public.format_paise_inr(p_total_paise) || ').',
        p_total_paise
      );
    end loop;
  end if;

  return jsonb_build_object(
    'expense_id', v_expense_id,
    'total_paise', p_total_paise,
    'audit_id', v_audit_id,
    'verification_status', v_status,
    'status', 'ok'
  );
end;
$$;

revoke all on function public.create_expense_with_splits(
  text, text, text, date, text, integer, text, boolean, uuid, boolean, uuid, jsonb, uuid, text
) from public, anon;
grant execute on function public.create_expense_with_splits(
  text, text, text, date, text, integer, text, boolean, uuid, boolean, uuid, jsonb, uuid, text
) to authenticated, service_role;

-- Backfill co-participant friend links for any existing multi-user entries
do $$
declare
  v_pair record;
begin
  for v_pair in
    with exp_users as (
      select e.id as expense_id, e.created_by as u_id from public.expenses e where e.created_by is not null
      union
      select e.id, e.paid_by_user_id from public.expenses e where e.paid_by_user_id is not null
      union
      select e.id, e.recipient_user_id from public.expenses e where e.recipient_user_id is not null
      union
      select s.expense_id, s.user_id from public.expense_splits s where s.user_id is not null
    )
    select distinct a.u_id as owner_uid, b.u_id as linked_uid
    from exp_users a
    join exp_users b on a.expense_id = b.expense_id and a.u_id <> b.u_id
  loop
    perform public.ensure_friend_link(v_pair.owner_uid, v_pair.linked_uid);
  end loop;
end $$;

-- 7. Support per-split settlement verification in two-step settlement_requests
alter table public.settlement_requests
  add column if not exists source_expense_id uuid references public.expenses(id) on delete set null,
  add column if not exists split_member_user_id uuid references public.profiles(id) on delete set null;

create unique index if not exists uidx_settlement_req_pending_split
  on public.settlement_requests (source_expense_id, split_member_user_id)
  where status = 'PENDING_COUNTERPARTY' and source_expense_id is not null and split_member_user_id is not null;

drop function if exists public.create_settlement_request(
  uuid, integer, text, boolean, text, text, text
);

create or replace function public.create_settlement_request(
  p_friend_id uuid,
  p_amount_paise integer,
  p_method text,
  p_payer_is_you boolean,
  p_tx_ref text default null,
  p_utr text default null,
  p_note text default null,
  p_source_expense_id uuid default null,
  p_split_member_friend_id uuid default null,
  p_split_member_is_you boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_friend public.friends%rowtype;
  v_exp public.expenses%rowtype;
  v_split public.expense_splits%rowtype;
  v_split_member_uid uuid := null;
  v_actor_name text;
  v_payer_uid uuid;
  v_recipient_uid uuid;
  v_req_id uuid;
  v_method_label text;
  v_title_context text := '';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_amount_paise is null or p_amount_paise <= 0 or p_amount_paise > 10000000 then
    raise exception 'Settlement amount must be a positive integer paise value';
  end if;

  if p_method not in ('upi', 'cash') then
    raise exception 'Invalid settlement method: %', p_method;
  end if;

  select * into v_friend
  from public.friends f
  where f.id = p_friend_id
    and f.owner_id = v_uid;

  if not found then
    raise exception 'Friend not found';
  end if;

  if v_friend.linked_user_id is null then
    raise exception 'Two-step verification requires a registered linked friend account';
  end if;

  if v_friend.linked_user_id = v_uid then
    raise exception 'Cannot initiate a settlement with yourself';
  end if;

  if p_payer_is_you then
    v_payer_uid := v_uid;
    v_recipient_uid := v_friend.linked_user_id;
  else
    v_payer_uid := v_friend.linked_user_id;
    v_recipient_uid := v_uid;
  end if;

  if p_source_expense_id is not null then
    select * into v_exp from public.expenses where id = p_source_expense_id;
    if not found or v_exp.expense_type <> 'split' then
      raise exception 'Source split expense not found';
    end if;
    if coalesce(v_exp.verification_status, 'verified') <> 'verified' then
      raise exception 'Verify the expense entry before settling shares';
    end if;

    if p_split_member_is_you is true then
      v_split_member_uid := v_uid;
    elsif p_split_member_friend_id is not null then
      select f.linked_user_id into v_split_member_uid
      from public.friends f where f.id = p_split_member_friend_id;
    else
      v_split_member_uid := v_payer_uid;
    end if;

    select * into v_split
    from public.expense_splits s
    where s.expense_id = p_source_expense_id
      and (
        (v_split_member_uid is not null and s.user_id = v_split_member_uid)
        or (p_split_member_friend_id is not null and s.friend_id = p_split_member_friend_id)
      )
    limit 1;

    if not found then
      raise exception 'Split member share not found';
    end if;

    if v_split.is_settled then
      raise exception 'This share is already settled';
    end if;

    if exists (
      select 1 from public.settlement_requests sr
      where sr.source_expense_id = p_source_expense_id
        and sr.split_member_user_id = coalesce(v_split_member_uid, v_payer_uid)
        and sr.status = 'PENDING_COUNTERPARTY'
    ) then
      raise exception 'A settlement verification request for this share is already pending';
    end if;

    v_title_context := ' for "' || v_exp.title || '"';
  end if;

  insert into public.settlement_requests (
    initiator_user_id,
    counterparty_user_id,
    payer_user_id,
    recipient_user_id,
    amount_paise,
    method,
    tx_ref,
    utr,
    note,
    source_expense_id,
    split_member_user_id,
    status
  ) values (
    v_uid,
    v_friend.linked_user_id,
    v_payer_uid,
    v_recipient_uid,
    p_amount_paise,
    p_method,
    nullif(btrim(coalesce(p_tx_ref, '')), ''),
    nullif(btrim(coalesce(p_utr, '')), ''),
    nullif(btrim(coalesce(p_note, '')), ''),
    p_source_expense_id,
    case when p_source_expense_id is not null then coalesce(v_split_member_uid, v_payer_uid) else null end,
    'PENDING_COUNTERPARTY'
  )
  returning id into v_req_id;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p
  where p.id = v_uid;

  v_method_label := case when p_method = 'upi' then 'UPI' else 'Cash' end;

  insert into public.expense_notifications (
    recipient_user_id,
    actor_user_id,
    actor_name,
    expense_id,
    audit_log_id,
    action,
    title,
    message,
    amount_paise
  ) values (
    v_friend.linked_user_id,
    v_uid,
    v_actor_name,
    p_source_expense_id,
    null,
    'settled',
    'Settlement Verification Needed',
    v_actor_name || ' requested ' || public.format_paise_inr(p_amount_paise) || ' (' || v_method_label || ') settlement' || v_title_context || '. Open Outlays to verify.',
    p_amount_paise
  );

  return jsonb_build_object(
    'request_id', v_req_id,
    'status', 'PENDING_COUNTERPARTY'
  );
end;
$$;

revoke all on function public.create_settlement_request(
  uuid, integer, text, boolean, text, text, text, uuid, uuid, boolean
) from public, anon;
grant execute on function public.create_settlement_request(
  uuid, integer, text, boolean, text, text, text, uuid, uuid, boolean
) to authenticated, service_role;

create or replace function public.respond_settlement_request(
  p_request_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.settlement_requests%rowtype;
  v_actor_name text;
  v_initiator_name text;
  v_payer_name text;
  v_recipient_name text;
  v_method_label text;
  v_time_label text;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_expense_id uuid;
  v_audit_id uuid;
  v_summary text;
  v_split_net integer := 0;
  v_settle_net integer := 0;
  v_bilateral_net integer := 0;
  v_remaining integer := 0;
  v_row record;
  v_touched_exp uuid;
  v_split_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_decision not in ('approve', 'reject', 'cancel') then
    raise exception 'Invalid decision: %', p_decision;
  end if;

  select * into v_req
  from public.settlement_requests r
  where r.id = p_request_id
    and (r.initiator_user_id = v_uid or r.counterparty_user_id = v_uid)
  for update;

  if not found then
    raise exception 'Settlement request not found or access denied';
  end if;

  if v_req.status <> 'PENDING_COUNTERPARTY' then
    raise exception 'Settlement request is already %', v_req.status;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p where p.id = v_uid;

  select coalesce(p.display_name, 'Friend') into v_initiator_name
  from public.profiles p where p.id = v_req.initiator_user_id;

  v_method_label := case when v_req.method = 'upi' then 'UPI' else 'Cash' end;

  if p_decision = 'cancel' then
    if v_uid <> v_req.initiator_user_id then
      raise exception 'Only the initiator can cancel a pending settlement request';
    end if;

    update public.settlement_requests
    set status = 'CANCELLED', resolved_at = now()
    where id = v_req.id;

    insert into public.expense_notifications (
      recipient_user_id, actor_user_id, actor_name, action, title, message, amount_paise
    ) values (
      v_req.counterparty_user_id, v_uid, v_actor_name, 'settled',
      'Settlement Request Cancelled',
      v_actor_name || ' cancelled the ' || public.format_paise_inr(v_req.amount_paise) || ' settlement request.',
      v_req.amount_paise
    );

    return jsonb_build_object('request_id', v_req.id, 'status', 'CANCELLED');
  end if;

  if p_decision = 'reject' then
    if v_uid <> v_req.counterparty_user_id then
      raise exception 'Only the counterparty can decline this settlement request';
    end if;

    update public.settlement_requests
    set status = 'REJECTED', resolved_at = now()
    where id = v_req.id;

    insert into public.expense_notifications (
      recipient_user_id, actor_user_id, actor_name, action, title, message, amount_paise
    ) values (
      v_req.initiator_user_id, v_uid, v_actor_name, 'settled',
      'Settlement Declined',
      v_actor_name || ' declined your ' || public.format_paise_inr(v_req.amount_paise) || ' (' || v_method_label || ') settlement request.',
      v_req.amount_paise
    );

    return jsonb_build_object('request_id', v_req.id, 'status', 'REJECTED');
  end if;

  if v_uid <> v_req.counterparty_user_id then
    raise exception 'Two-step verification error: only the other party can approve this settlement';
  end if;

  select coalesce(p.display_name, 'Payer') into v_payer_name
  from public.profiles p where p.id = v_req.payer_user_id;

  select coalesce(p.display_name, 'Receiver') into v_recipient_name
  from public.profiles p where p.id = v_req.recipient_user_id;

  v_time_label := to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM');

  insert into public.expenses (
    created_by, title, note, category, expense_type, expense_date, expense_time,
    total_paise, split_mode, paid_by_user_id, paid_by_friend_id,
    recipient_user_id, recipient_friend_id,
    verification_status, verified_by_user_ids, is_locked
  ) values (
    v_uid,
    v_payer_name || ' → ' || v_recipient_name || ' (' || v_method_label || ')',
    nullif(btrim(coalesce(v_req.utr, '')), ''),
    'SETTLED',
    'settlement',
    v_today,
    v_time_label,
    v_req.amount_paise,
    'exact',
    v_req.payer_user_id,
    null,
    v_req.recipient_user_id,
    null,
    'verified',
    array[v_req.initiator_user_id, v_uid],
    true
  )
  returning id into v_expense_id;

  v_summary := 'Settled (' || v_method_label || ') • ' || v_payer_name
    || ' paid ' || v_recipient_name
    || ' (' || public.format_paise_inr(v_req.amount_paise) || ') at ' || v_time_label;

  insert into public.expense_audit_logs (
    expense_id, expense_snapshot_id, actor_user_id, actor_name,
    action, summary_text, old_total_paise, new_total_paise
  ) values (
    v_expense_id, v_expense_id, v_uid, v_actor_name,
    'settled', v_summary, null, v_req.amount_paise
  )
  returning id into v_audit_id;

  update public.settlement_requests
  set
    status = 'APPROVED',
    expense_id = v_expense_id,
    resolved_at = now()
  where id = v_req.id;

  if v_req.source_expense_id is not null then
    -- Mark the exact split row on source_expense_id as settled
    update public.expense_splits s
       set is_settled = true,
           settled_at = now(),
           settlement_expense_id = v_expense_id
     where s.expense_id = v_req.source_expense_id
       and s.user_id = coalesce(v_req.split_member_user_id, v_req.payer_user_id)
       and s.is_settled = false
     returning s.id into v_split_id;

    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, new_total_paise
    ) values (
      v_req.source_expense_id, v_req.source_expense_id, v_uid, v_actor_name,
      'settled', v_summary, v_req.amount_paise
    );
  else
    select coalesce(sum(
      case
        when e.paid_by_user_id = v_req.recipient_user_id and s.user_id = v_req.payer_user_id then s.amount_paise
        when e.paid_by_user_id = v_req.payer_user_id and s.user_id = v_req.recipient_user_id then -s.amount_paise
        else 0
      end
    ), 0) into v_split_net
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.expense_type = 'split'
      and coalesce(e.verification_status, 'verified') = 'verified'
      and (
        (e.paid_by_user_id = v_req.recipient_user_id and s.user_id = v_req.payer_user_id)
        or (e.paid_by_user_id = v_req.payer_user_id and s.user_id = v_req.recipient_user_id)
      );

    select coalesce(sum(
      case
        when e.paid_by_user_id = v_req.payer_user_id and e.recipient_user_id = v_req.recipient_user_id then -e.total_paise
        when e.paid_by_user_id = v_req.recipient_user_id and e.recipient_user_id = v_req.payer_user_id then e.total_paise
        else 0
      end
    ), 0) into v_settle_net
    from public.expenses e
    where e.expense_type = 'settlement'
      and coalesce(e.verification_status, 'verified') = 'verified';

    v_bilateral_net := v_split_net + v_settle_net;

    if v_bilateral_net = 0 then
      for v_touched_exp in
        with updated_splits as (
          update public.expense_splits s
             set is_settled = true,
                 settled_at = now(),
                 settlement_expense_id = v_expense_id
            from public.expenses e
           where s.expense_id = e.id
             and e.expense_type = 'split'
             and coalesce(e.verification_status, 'verified') = 'verified'
             and s.is_settled = false
             and s.amount_paise > 0
             and (
               (e.paid_by_user_id = v_req.recipient_user_id and s.user_id = v_req.payer_user_id)
               or (e.paid_by_user_id = v_req.payer_user_id and s.user_id = v_req.recipient_user_id)
             )
          returning s.expense_id
        )
        select distinct expense_id from updated_splits
      loop
        insert into public.expense_audit_logs (
          expense_id, expense_snapshot_id, actor_user_id, actor_name,
          action, summary_text, new_total_paise
        ) values (
          v_touched_exp, v_touched_exp, v_uid, v_actor_name,
          'settled', v_summary, v_req.amount_paise
        );
      end loop;
    else
      v_remaining := v_req.amount_paise;
      for v_row in
        select s.id as split_id, s.expense_id, s.amount_paise
        from public.expense_splits s
        join public.expenses e on e.id = s.expense_id
        where e.expense_type = 'split'
          and coalesce(e.verification_status, 'verified') = 'verified'
          and e.paid_by_user_id = v_req.recipient_user_id
          and s.user_id = v_req.payer_user_id
          and s.is_settled = false
          and s.amount_paise > 0
        order by e.expense_date asc, e.created_at asc
        for update of s
      loop
        if v_row.amount_paise <= v_remaining then
          v_remaining := v_remaining - v_row.amount_paise;
          update public.expense_splits
             set is_settled = true,
                 settled_at = now(),
                 settlement_expense_id = v_expense_id
           where id = v_row.split_id;

          insert into public.expense_audit_logs (
            expense_id, expense_snapshot_id, actor_user_id, actor_name,
            action, summary_text, new_total_paise
          ) values (
            v_row.expense_id, v_row.expense_id, v_uid, v_actor_name,
            'settled', v_summary, v_row.amount_paise
          );
        end if;
      end loop;
    end if;
  end if;

  insert into public.expense_notifications (
    recipient_user_id, actor_user_id, actor_name,
    expense_id, audit_log_id, action, title, message, amount_paise
  ) values (
    v_req.initiator_user_id,
    v_uid,
    v_actor_name,
    v_expense_id,
    v_audit_id,
    'settled',
    'Settlement Approved',
    v_actor_name || ' approved your ' || public.format_paise_inr(v_req.amount_paise) || ' settlement. Balance updated!',
    v_req.amount_paise
  );

  return jsonb_build_object(
    'request_id', v_req.id,
    'expense_id', v_expense_id,
    'status', 'APPROVED'
  );
end;
$$;

revoke all on function public.respond_settlement_request(uuid, text) from public, anon;
grant execute on function public.respond_settlement_request(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
