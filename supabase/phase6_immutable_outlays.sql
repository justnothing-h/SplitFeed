-- ============================================================================
-- Outlays Phase 6: Clear Temp Test Ledger Data + Enforce Immutable Mutual Ledger
-- 1. Removes temporary test expenses, splits, audit logs, and notifications
--    while preserving registered profiles and verified friend links.
-- 2. Adds mutual verification columns (`verification_status`, `awaiting_user_ids`,
--    `verified_by_user_ids`, `integrity_hash`, `is_locked`) to `public.expenses`.
-- 3. Enforces PostgreSQL trigger `trg_expenses_immutable_lock` preventing UPDATE
--    or DELETE on any verified/locked entry (no silent data alteration).
-- 4. Adds atomic `verify_shared_entry(p_expense_id, p_decision)` RPC.
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/ttfeucxpmtjqatqzhmjs/sql/new
-- ============================================================================

begin;

-- Ensure any prior lock trigger is dropped before cleanup & column upgrade
drop trigger if exists trg_expenses_immutable_lock on public.expenses;

-- 1. Clear temporary test ledger rows safely (keep profiles & linked friends)
alter table public.expense_audit_logs disable trigger trg_audit_immutable_update;
delete from public.expense_notifications;
delete from public.expense_audit_logs;
delete from public.expense_splits;
delete from public.expenses;
alter table public.expense_audit_logs enable trigger trg_audit_immutable_update;

-- 2. Add Mutual Verification & Immutability Columns to `public.expenses`
alter table public.expenses
  add column if not exists verification_status text not null default 'verified'
    check (verification_status in ('pending', 'verified', 'rejected', 'voided')),
  add column if not exists awaiting_user_ids uuid[] not null default '{}',
  add column if not exists verified_by_user_ids uuid[] not null default '{}',
  add column if not exists integrity_hash text,
  add column if not exists is_locked boolean not null default false;

-- 3. Postgres Trigger: forbid UPDATE or unauthorized DELETE once locked (`is_locked = true`)
-- Uses to_jsonb(old) so cached PL/pgSQL trigger plans never throw "record old has no field is_locked"
create or replace function public.prevent_locked_expense_mutation()
returns trigger
language plpgsql
as $$
begin
  if coalesce((to_jsonb(old) ->> 'is_locked')::boolean, false) = true then
    if tg_op = 'DELETE' and current_setting('outlays.allow_owner_delete', true) = '1' then
      return old;
    end if;
    raise exception 'Outlays invariant violation: verified entry % is immutable and cannot be altered or deleted.', old.id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_expenses_immutable_lock on public.expenses;
create trigger trg_expenses_immutable_lock
  before update or delete on public.expenses
  for each row execute procedure public.prevent_locked_expense_mutation();

-- Allow FK ON DELETE SET NULL on expense_audit_logs.expense_id ONLY during audited owner delete
create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE'
     and current_setting('outlays.allow_owner_delete', true) = '1'
     and new.expense_id is null
     and new.summary_text = old.summary_text
     and new.action = old.action then
    return new;
  end if;
  raise exception 'expense_audit_logs is strictly immutable (append-only)';
end;
$$;

-- 4. Allow payer or creator (owner) to delete mistaken solo or split entries (with audit trail); block deleting settlements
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
  v_target_uid uuid;
  v_affected_uids uuid[];
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_exp
  from public.expenses
  where id = p_expense_id
  for update;

  if not found then
    raise exception 'Entry not found';
  end if;

  if v_exp.expense_type = 'settlement' then
    raise exception 'Settlement entries are permanent and cannot be deleted.';
  end if;

  if not (
    v_exp.created_by = v_uid
    or (v_exp.paid_by_user_id is not null and v_exp.paid_by_user_id = v_uid)
  ) then
    raise exception 'Only the payer or creator can delete a mistaken expense or split.';
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p where p.id = v_uid;

  select coalesce(array_agg(distinct u_id), '{}')
  into v_affected_uids
  from (
    select s.user_id as u_id from public.expense_splits s where s.expense_id = v_exp.id and s.user_id is not null
    union
    select v_exp.paid_by_user_id as u_id
    union
    select v_exp.created_by as u_id
  ) p
  where u_id is not null and u_id <> v_uid;

  perform set_config('outlays.allow_owner_delete', '1', true);
  delete from public.expense_splits where expense_id = v_exp.id;
  delete from public.expenses where id = v_exp.id;

  if v_exp.expense_type <> 'solo' then
    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, old_total_paise, new_total_paise
    ) values (
      null, v_exp.id, v_uid, v_actor_name,
      'deleted',
      'Deleted by ' || v_actor_name || ' (' || public.format_paise_inr(v_exp.total_paise) || ')',
      v_exp.total_paise, 0
    );

    foreach v_target_uid in array v_affected_uids
    loop
      insert into public.expense_notifications (
        recipient_user_id, actor_user_id, actor_name,
        expense_id, action, title, message, amount_paise
      ) values (
        v_target_uid, v_uid, v_actor_name,
        v_exp.id, 'deleted',
        'Entry Deleted',
        v_actor_name || ' deleted mistaken split "' || v_exp.title || '" (' || public.format_paise_inr(v_exp.total_paise) || ').',
        v_exp.total_paise
      );
    end loop;
  end if;

  return jsonb_build_object('deleted', true, 'id', v_exp.id);
end;
$$;

grant execute on function public.delete_expense_with_audit(uuid) to authenticated;

-- 5. Atomic Mutual Verification RPC for Shared Entries
create or replace function public.verify_shared_entry(
  p_expense_id uuid,
  p_decision text -- 'verify' | 'reject' | 'cancel'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_exp public.expenses%rowtype;
  v_actor_name text;
  v_remaining uuid[];
  v_next_status text;
  v_next_locked boolean := false;
  v_target_uid uuid;
  v_amount_label text;
  v_msg text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_decision not in ('verify', 'reject', 'cancel') then
    raise exception 'Invalid decision: %', p_decision;
  end if;

  select * into v_exp
  from public.expenses
  where id = p_expense_id
  for update;

  if not found then
    raise exception 'Entry not found';
  end if;

  if v_exp.verification_status <> 'pending' then
    raise exception 'Entry has already been resolved (%).', v_exp.verification_status;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p where p.id = v_uid;

  v_amount_label := public.format_paise_inr(v_exp.total_paise);

  if p_decision = 'cancel' then
    if v_exp.created_by <> v_uid then
      raise exception 'Only the creator may cancel a pending entry.';
    end if;
    update public.expenses
       set verification_status = 'voided',
           awaiting_user_ids = '{}',
           is_locked = true
     where id = v_exp.id;

    v_msg := v_actor_name || ' cancelled pending "' || v_exp.title || '" (' || v_amount_label || ')';
    for v_target_uid in select unnest(v_exp.awaiting_user_ids)
    loop
      if v_target_uid <> v_uid then
        insert into public.expense_notifications (
          recipient_user_id, actor_user_id, actor_name, expense_id, action, title, message, amount_paise
        ) values (
          v_target_uid, v_uid, v_actor_name, v_exp.id, 'deleted', 'Entry Cancelled', v_msg, v_exp.total_paise
        );
      end if;
    end loop;
    return jsonb_build_object('id', v_exp.id, 'status', 'voided');
  end if;

  if not (v_uid = any(v_exp.awaiting_user_ids)) then
    raise exception 'Only the counterparty awaiting verification may approve or decline this entry.';
  end if;

  if p_decision = 'reject' then
    update public.expenses
       set verification_status = 'rejected',
           awaiting_user_ids = '{}',
           is_locked = true
     where id = v_exp.id;

    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name, action, summary_text, new_total_paise
    ) values (
      v_exp.id, v_exp.id, v_uid, v_actor_name, 'deleted',
      'Declined by ' || v_actor_name || ' (' || v_amount_label || ')', v_exp.total_paise
    );

    insert into public.expense_notifications (
      recipient_user_id, actor_user_id, actor_name, expense_id, action, title, message, amount_paise
    ) values (
      v_exp.created_by, v_uid, v_actor_name, v_exp.id, 'deleted',
      'Entry Declined', v_actor_name || ' declined "' || v_exp.title || '" (' || v_amount_label || ')', v_exp.total_paise
    );

    return jsonb_build_object('id', v_exp.id, 'status', 'rejected');
  end if;

  -- p_decision = 'verify'
  select coalesce(array_agg(x), '{}') into v_remaining
  from unnest(v_exp.awaiting_user_ids) as x
  where x <> v_uid;

  if array_length(v_remaining, 1) is null or array_length(v_remaining, 1) = 0 then
    v_next_status := 'verified';
    v_next_locked := true;
  else
    v_next_status := 'pending';
    v_next_locked := false;
  end if;

  update public.expenses
     set awaiting_user_ids = v_remaining,
         verified_by_user_ids = array_append(coalesce(verified_by_user_ids, '{}'), v_uid),
         verification_status = v_next_status,
         is_locked = v_next_locked
   where id = v_exp.id;

  insert into public.expense_audit_logs (
    expense_id, expense_snapshot_id, actor_user_id, actor_name, action, summary_text, new_total_paise
  ) values (
    v_exp.id, v_exp.id, v_uid, v_actor_name, 'created',
    'Verified & locked by ' || v_actor_name || ' (' || v_amount_label || ')', v_exp.total_paise
  );

  insert into public.expense_notifications (
    recipient_user_id, actor_user_id, actor_name, expense_id, action, title, message, amount_paise
  ) values (
    v_exp.created_by, v_uid, v_actor_name, v_exp.id, 'created',
    'Entry Verified', v_actor_name || ' verified "' || v_exp.title || '" (' || v_amount_label || ')', v_exp.total_paise
  );

  return jsonb_build_object('id', v_exp.id, 'status', v_next_status, 'is_locked', v_next_locked);
end;
$$;

grant execute on function public.verify_shared_entry(uuid, text) to authenticated;

-- 6. Upgrade create_expense_with_splits: shared entries start PENDING counterparty verification & cannot be silently edited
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
    select e.total_paise, e.expense_type
    into v_old_total_paise, v_old_type
    from public.expenses e
    where e.id = p_expense_id and e.created_by = v_uid;

    if not found then
      raise exception 'Entry not found or access denied';
    end if;
    if v_old_type <> 'solo' or p_expense_type <> 'solo' then
      raise exception 'Shared entries cannot be edited after creation.';
    end if;

    v_is_edit := true;
    update public.expenses
    set
      title = btrim(p_title),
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
      created_by, title, category, expense_type, expense_date, expense_time,
      total_paise, split_mode,
      paid_by_user_id, paid_by_friend_id,
      recipient_user_id, recipient_friend_id,
      verification_status, verified_by_user_ids, is_locked
    ) values (
      v_uid, btrim(p_title), p_category, p_expense_type, p_expense_date, p_expense_time,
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

    v_summary := 'Appended by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') • ' || v_time_label;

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
        'Verify New Entry',
        v_actor_name || ' added "' || btrim(p_title) || '" (' || public.format_paise_inr(p_total_paise) || '). Verify to update balances.',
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

commit;
