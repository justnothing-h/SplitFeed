/**
 * Outlays Phase 7: Optional Entry Notes & Per-Member Split Settlement Tracking
 * Run in Supabase SQL Editor:
 *   https://supabase.com/dashboard/project/ttfeucxpmtjqatqzhmjs/sql/new
 */

begin;

-- 1. Optional note on expenses + settled flags on individual split member rows
alter table public.expenses
  add column if not exists note text;

alter table public.expense_splits
  add column if not exists is_settled boolean not null default false,
  add column if not exists settled_at timestamptz,
  add column if not exists settlement_expense_id uuid;

-- Drop redundant FK on settlement_expense_id so PostgREST embed expenses -> expense_splits stays unambiguous
do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.conrelid = 'public.expense_splits'::regclass
      and c.contype = 'f'
      and a.attname = 'settlement_expense_id'
  loop
    execute format('alter table public.expense_splits drop constraint %I', v_con);
  end loop;
end $$;

-- 2. Drop legacy 13-arg overload to prevent PGRST203 ambiguity, then install 14-arg version with `p_note`
drop function if exists public.create_expense_with_splits(
  text, text, text, date, text, integer, text, boolean, uuid, boolean, uuid, jsonb, uuid
);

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

-- 3. Atomic RPC to settle a single member's share inside a split expense
create or replace function public.settle_split_member(
  p_expense_id uuid,
  p_member_friend_id uuid default null,
  p_member_is_you boolean default false,
  p_method text default 'upi',
  p_utr text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_exp public.expenses%rowtype;
  v_split public.expense_splits%rowtype;
  v_member_uid uuid;
  v_payer_uid uuid;
  v_recipient_uid uuid;
  v_payer_name text;
  v_recipient_name text;
  v_actor_name text;
  v_settlement_id uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_time_label text := to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM');
  v_method_label text := case when p_method = 'cash' then 'Cash' else 'UPI' end;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_exp from public.expenses where id = p_expense_id for update;
  if not found or v_exp.expense_type <> 'split' then
    raise exception 'Split expense not found';
  end if;

  if p_member_is_you then
    v_member_uid := v_uid;
  elsif p_member_friend_id is not null then
    select f.linked_user_id into v_member_uid
    from public.friends f where f.id = p_member_friend_id;
  end if;

  select * into v_split
  from public.expense_splits s
  where s.expense_id = p_expense_id
    and (
      (v_member_uid is not null and s.user_id = v_member_uid)
      or (p_member_friend_id is not null and s.friend_id = p_member_friend_id)
    )
  limit 1
  for update;

  if not found then
    raise exception 'Split member share not found';
  end if;

  if v_split.is_settled then
    raise exception 'This member share is already settled';
  end if;

  v_payer_uid := coalesce(v_split.user_id, v_member_uid);
  v_recipient_uid := v_exp.paid_by_user_id;

  if v_uid <> v_exp.paid_by_user_id and v_uid <> v_exp.created_by and v_uid <> v_payer_uid then
    raise exception 'Only a participant in this split can record its settlement';
  end if;

  select coalesce(display_name, 'Payer') into v_payer_name from public.profiles where id = v_payer_uid;
  select coalesce(display_name, 'Receiver') into v_recipient_name from public.profiles where id = v_recipient_uid;
  select coalesce(display_name, 'Friend') into v_actor_name from public.profiles where id = v_uid;

  insert into public.expenses (
    created_by, title, note, category, expense_type, expense_date, expense_time,
    total_paise, split_mode,
    paid_by_user_id, recipient_user_id,
    verification_status, verified_by_user_ids, is_locked
  ) values (
    v_uid,
    coalesce(v_payer_name, 'Member') || ' settled ' || v_exp.title,
    nullif(btrim(coalesce(p_utr, '')), ''),
    'SETTLED',
    'settlement',
    v_today,
    v_time_label,
    v_split.amount_paise,
    'exact',
    v_payer_uid,
    v_recipient_uid,
    'verified',
    array[v_uid],
    true
  )
  returning id into v_settlement_id;

  update public.expense_splits
     set is_settled = true,
         settled_at = now(),
         settlement_expense_id = v_settlement_id
   where id = v_split.id;

  insert into public.expense_audit_logs (
    expense_id, expense_snapshot_id, actor_user_id, actor_name,
    action, summary_text, old_total_paise, new_total_paise
  ) values (
    p_expense_id, p_expense_id, v_uid, v_actor_name,
    'settled',
    coalesce(v_payer_name, 'Member') || ' settled ' || public.format_paise_inr(v_split.amount_paise) || ' (' || v_method_label || ') • ' || v_time_label,
    v_exp.total_paise, v_split.amount_paise
  );

  if v_payer_uid is not null and v_payer_uid <> v_uid then
    insert into public.expense_notifications (
      recipient_user_id, actor_user_id, actor_name,
      expense_id, action, title, message, amount_paise
    ) values (
      v_payer_uid, v_uid, v_actor_name,
      v_settlement_id, 'settled',
      'Share Settled',
      v_actor_name || ' marked your ' || public.format_paise_inr(v_split.amount_paise) || ' share in "' || v_exp.title || '" settled (' || v_method_label || ').',
      v_split.amount_paise
    );
  end if;

  if v_recipient_uid is not null and v_recipient_uid <> v_uid then
    insert into public.expense_notifications (
      recipient_user_id, actor_user_id, actor_name,
      expense_id, action, title, message, amount_paise
    ) values (
      v_recipient_uid, v_uid, v_actor_name,
      v_settlement_id, 'settled',
      'Share Settled',
      v_actor_name || ' settled ' || public.format_paise_inr(v_split.amount_paise) || ' for "' || v_exp.title || '" (' || v_method_label || ').',
      v_split.amount_paise
    );
  end if;

  return jsonb_build_object(
    'settlement_id', v_settlement_id,
    'expense_id', p_expense_id,
    'split_id', v_split.id,
    'amount_paise', v_split.amount_paise
  );
end;
$$;

revoke all on function public.settle_split_member(uuid, uuid, boolean, text, text) from public, anon;
grant execute on function public.settle_split_member(uuid, uuid, boolean, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
