-- ============================================================================
-- Outlays: Non-Destructive Fix for Deleting Solo & Split Records
-- 1. Safely drops & recreates `trg_expenses_immutable_lock` using to_jsonb(old)
--    so cached PL/pgSQL plans never fail with `record "old" has no field "is_locked"`.
-- 2. Adds missing Phase 6 columns (`if not exists`) without deleting any user data.
-- 3. Allows FK `ON DELETE SET NULL` on `expense_audit_logs.expense_id` only inside
--    `delete_expense_with_audit` when the payer or creator deletes a mistaken entry.
-- Paste & run once in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/ttfeucxpmtjqatqzhmjs/sql/new
-- ============================================================================

begin;

drop trigger if exists trg_expenses_immutable_lock on public.expenses;

alter table public.expenses
  add column if not exists verification_status text not null default 'verified'
    check (verification_status in ('pending', 'verified', 'rejected', 'voided')),
  add column if not exists awaiting_user_ids uuid[] not null default '{}',
  add column if not exists verified_by_user_ids uuid[] not null default '{}',
  add column if not exists integrity_hash text,
  add column if not exists is_locked boolean not null default false;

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

create trigger trg_expenses_immutable_lock
  before update or delete on public.expenses
  for each row execute procedure public.prevent_locked_expense_mutation();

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

commit;
