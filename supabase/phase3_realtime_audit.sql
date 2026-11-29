-- ============================================================================
-- SplitFeed Phase 3 Migration: Realtime Sync, Immutable Audit Trail & Alerts
-- Safe & idempotent: run this in Supabase SQL Editor on top of Phase 2 schema.
-- ============================================================================

-- 1. Formatting helper for readable audit log summaries (e.g. ₹1,200 or ₹33.34)
create or replace function public.format_paise_inr(p_paise integer)
returns text
language sql
immutable
as $$
  select case
    when p_paise is null then '₹0'
    when (abs(p_paise) % 100) = 0 then '₹' || (abs(p_paise) / 100)::text
    else '₹' || to_char((abs(p_paise)::numeric / 100.0), 'FM999999990.00')
  end;
$$;

-- 2. Immutable Activity Audit Trail Table ------------------------------------
create table if not exists public.expense_audit_logs (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid references public.expenses(id) on delete set null,
  expense_snapshot_id uuid not null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  action text not null check (action in ('created', 'edited', 'deleted', 'settled')),
  summary_text text not null,
  old_total_paise integer,
  new_total_paise integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_snapshot on public.expense_audit_logs (expense_snapshot_id, created_at asc);
create index if not exists idx_audit_expense on public.expense_audit_logs (expense_id, created_at asc);

-- Strictly prevent any UPDATE or DELETE on audit logs (append-only invariant)
create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'expense_audit_logs is strictly immutable (append-only)';
end;
$$;

drop trigger if exists trg_audit_immutable_update on public.expense_audit_logs;
create trigger trg_audit_immutable_update
  before update or delete on public.expense_audit_logs
  for each row execute procedure public.prevent_audit_mutation();

-- 3. In-App Notification Center Table ---------------------------------------
create table if not exists public.expense_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  expense_id uuid,
  audit_log_id uuid references public.expense_audit_logs(id) on delete set null,
  action text not null check (action in ('created', 'edited', 'deleted', 'settled')),
  title text not null,
  message text not null,
  amount_paise integer not null default 0,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notif_recipient on public.expense_notifications (recipient_user_id, created_at desc);

-- 4. RLS Policies for Audit Logs & Notifications ----------------------------
alter table public.expense_audit_logs enable row level security;
alter table public.expense_notifications enable row level security;

drop policy if exists "audit_select_participant" on public.expense_audit_logs;
create policy "audit_select_participant"
  on public.expense_audit_logs for select
  to authenticated
  using (
    actor_user_id = auth.uid()
    or public.is_expense_participant(expense_snapshot_id, auth.uid())
    or exists (
      select 1
      from public.expense_notifications n
      where n.audit_log_id = id
        and n.recipient_user_id = auth.uid()
    )
  );

drop policy if exists "notif_select_own" on public.expense_notifications;
create policy "notif_select_own"
  on public.expense_notifications for select
  to authenticated
  using (auth.uid() = recipient_user_id);

drop policy if exists "notif_update_own" on public.expense_notifications;
create policy "notif_update_own"
  on public.expense_notifications for update
  to authenticated
  using (auth.uid() = recipient_user_id)
  with check (auth.uid() = recipient_user_id);

-- 5. Upgrade create_expense_with_splits to append immutable audit logs + alerts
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
  p_expense_id uuid default null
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
  v_is_edit boolean := false;
  v_old_total_paise integer;
  v_old_title text;
  v_actor_name text;
  v_action text;
  v_summary text;
  v_notif_title text;
  v_notif_msg text;
  v_audit_id uuid;
  v_time_label text;
  v_target_uid uuid;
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

  if p_expense_type <> 'settlement' then
    select coalesce(sum((elem ->> 'amount_paise')::integer), 0)
    into v_split_sum
    from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb)) as elem;

    if v_split_sum <> p_total_paise then
      raise exception 'Split sum (%) does not match total_paise (%)', v_split_sum, p_total_paise;
    end if;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p
  where p.id = v_uid;

  v_time_label := coalesce(
    nullif(btrim(p_expense_time), ''),
    to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM')
  );

  if p_paid_by_is_you then
    v_paid_by_user_id := v_uid;
  elsif p_paid_by_friend_id is not null then
    select f.linked_user_id into v_paid_by_user_id
    from public.friends f
    where f.id = p_paid_by_friend_id;
  end if;

  if p_recipient_is_you is true then
    v_recipient_user_id := v_uid;
  elsif p_recipient_friend_id is not null then
    select f.linked_user_id into v_recipient_user_id
    from public.friends f
    where f.id = p_recipient_friend_id;
  end if;

  if p_expense_id is not null then
    select e.total_paise, e.title
    into v_old_total_paise, v_old_title
    from public.expenses e
    where e.id = p_expense_id
      and public.is_expense_participant(e.id, v_uid);

    if not found then
      raise exception 'Expense not found or access denied';
    end if;

    v_is_edit := true;

    update public.expenses
    set
      title = btrim(p_title),
      category = p_category,
      expense_type = p_expense_type,
      expense_date = p_expense_date,
      expense_time = p_expense_time,
      total_paise = p_total_paise,
      split_mode = p_split_mode,
      paid_by_user_id = v_paid_by_user_id,
      paid_by_friend_id = case when p_paid_by_is_you then null else p_paid_by_friend_id end,
      recipient_user_id = v_recipient_user_id,
      recipient_friend_id = case when p_recipient_is_you is true then null else p_recipient_friend_id end
    where id = p_expense_id
    returning id into v_expense_id;

    delete from public.expense_splits where expense_id = v_expense_id;
  else
    insert into public.expenses (
      created_by, title, category, expense_type, expense_date, expense_time,
      total_paise, split_mode,
      paid_by_user_id, paid_by_friend_id,
      recipient_user_id, recipient_friend_id
    ) values (
      v_uid, btrim(p_title), p_category, p_expense_type, p_expense_date, p_expense_time,
      p_total_paise, p_split_mode,
      v_paid_by_user_id, case when p_paid_by_is_you then null else p_paid_by_friend_id end,
      v_recipient_user_id, case when p_recipient_is_you is true then null else p_recipient_friend_id end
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
        from public.friends f
        where f.id = v_item_friend_id;
      end if;
    end if;

    insert into public.expense_splits (expense_id, user_id, friend_id, amount_paise)
    values (v_expense_id, v_item_user_id, v_item_friend_id, v_item_amount);
  end loop;

  -- Append Immutable Activity Audit Log
  if p_expense_type = 'settlement' then
    v_action := 'settled';
    v_summary := 'Settled by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') at ' || v_time_label;
    v_notif_title := '🤝 Settlement Recorded';
    v_notif_msg := v_actor_name || ' recorded a settlement of ' || public.format_paise_inr(p_total_paise) || ' (' || btrim(p_title) || ').';
  elsif v_is_edit then
    v_action := 'edited';
    v_summary := 'Edited by ' || v_actor_name || ' from ' || public.format_paise_inr(v_old_total_paise) || ' to ' || public.format_paise_inr(p_total_paise) || ' at ' || to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM');
    v_notif_title := '✏️ Split Edited';
    v_notif_msg := v_actor_name || ' edited "' || btrim(p_title) || '" from ' || public.format_paise_inr(v_old_total_paise) || ' to ' || public.format_paise_inr(p_total_paise) || '.';
  else
    v_action := 'created';
    v_summary := 'Created by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') at ' || v_time_label;
    v_notif_title := '⚡ New Split Added';
    v_notif_msg := v_actor_name || ' added "' || btrim(p_title) || '" for ' || public.format_paise_inr(p_total_paise) || '.';
  end if;

  if p_expense_type <> 'solo' then
    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, old_total_paise, new_total_paise
    ) values (
      v_expense_id, v_expense_id, v_uid, v_actor_name,
      v_action, v_summary, v_old_total_paise, p_total_paise
    )
    returning id into v_audit_id;

    -- Notify all other linked participants
    for v_target_uid in
      select distinct u_id
      from (
        select s.user_id as u_id from public.expense_splits s where s.expense_id = v_expense_id and s.user_id is not null
        union
        select v_paid_by_user_id as u_id
        union
        select v_recipient_user_id as u_id
      ) participants
      where u_id is not null and u_id <> v_uid
    loop
      insert into public.expense_notifications (
        recipient_user_id, actor_user_id, actor_name,
        expense_id, audit_log_id, action, title, message, amount_paise
      ) values (
        v_target_uid, v_uid, v_actor_name,
        v_expense_id, v_audit_id, v_action, v_notif_title, v_notif_msg, p_total_paise
      );
    end loop;
  end if;

  return jsonb_build_object(
    'expense_id', v_expense_id,
    'total_paise', p_total_paise,
    'audit_id', v_audit_id,
    'status', 'ok'
  );
end;
$$;

-- 6. RPC: Delete expense with immutable audit log + friend notifications ------
create or replace function public.delete_expense_with_audit(p_expense_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_exp public.expenses%rowtype;
  v_actor_name text;
  v_audit_id uuid;
  v_summary text;
  v_participant_uids uuid[];
  v_target_uid uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_exp
  from public.expenses e
  where e.id = p_expense_id
    and (e.created_by = v_uid or e.paid_by_user_id = v_uid or public.is_expense_participant(e.id, v_uid));

  if not found then
    raise exception 'Expense not found or access denied';
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p
  where p.id = v_uid;

  select array_agg(distinct u_id)
  into v_participant_uids
  from (
    select s.user_id as u_id from public.expense_splits s where s.expense_id = p_expense_id and s.user_id is not null
    union
    select v_exp.paid_by_user_id as u_id
    union
    select v_exp.recipient_user_id as u_id
    union
    select v_exp.created_by as u_id
  ) t
  where u_id is not null and u_id <> v_uid;

  if v_exp.expense_type <> 'solo' then
    v_summary := 'Deleted by ' || v_actor_name || ' (' || v_exp.title || ' • ' || public.format_paise_inr(v_exp.total_paise) || ') at ' || to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM');

    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, old_total_paise, new_total_paise
    ) values (
      null, p_expense_id, v_uid, v_actor_name,
      'deleted', v_summary, v_exp.total_paise, 0
    )
    returning id into v_audit_id;

    if v_participant_uids is not null then
      foreach v_target_uid in array v_participant_uids
      loop
        insert into public.expense_notifications (
          recipient_user_id, actor_user_id, actor_name,
          expense_id, audit_log_id, action, title, message, amount_paise
        ) values (
          v_target_uid, v_uid, v_actor_name,
          p_expense_id, v_audit_id, 'deleted',
          '🗑️ Split Deleted',
          v_actor_name || ' deleted "' || v_exp.title || '" (' || public.format_paise_inr(v_exp.total_paise) || ').',
          v_exp.total_paise
        );
      end loop;
    end if;
  end if;

  delete from public.expenses where id = p_expense_id;

  return jsonb_build_object('deleted_id', p_expense_id, 'status', 'ok');
end;
$$;

-- 7. Enable Supabase Realtime Publication & Replica Identity ----------------
alter table public.expenses replica identity full;
alter table public.expense_splits replica identity full;
alter table public.expense_audit_logs replica identity full;
alter table public.expense_notifications replica identity full;
alter table public.friends replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.expenses;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.expense_splits;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.expense_audit_logs;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.expense_notifications;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.friends;
exception when duplicate_object then null;
end $$;
