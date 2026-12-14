-- ============================================================================
-- Outlays Phase 10: Preserve Net Balance When Deleting Settled Split Entries
-- 1. When deleting a split entry that has already-settled split shares,
--    atomically remove/reduce the linked settlement transfer row(s) so net
--    balances remain exact and never flip in reverse.
-- 2. Clean up any orphaned per-split settlement entries whose source split was
--    previously deleted.
-- ============================================================================

begin;

-- Allow audited owner deletion/adjustment inside SECURITY DEFINER RPCs
create or replace function public.prevent_locked_expense_mutation()
returns trigger
language plpgsql
as $$
begin
  if coalesce((to_jsonb(old) ->> 'is_locked')::boolean, false) = true then
    if current_setting('outlays.allow_owner_delete', true) = '1' then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    raise exception 'Outlays invariant violation: verified entry % is immutable and cannot be altered or deleted.', old.id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Upgrade delete_expense_with_audit to reconcile linked settlements before deleting a settled split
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
  v_link record;
  v_settle_exp public.expenses%rowtype;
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

  -- Reconcile any settled shares on this entry so linked settlement rows do not swing balances back
  for v_link in
    select
      s.settlement_expense_id as settle_id,
      coalesce(sum(s.amount_paise), 0)::integer as settled_paise
    from public.expense_splits s
    where s.expense_id = v_exp.id
      and s.is_settled = true
      and s.settlement_expense_id is not null
      and s.amount_paise > 0
      and (v_exp.paid_by_user_id is null or s.user_id is distinct from v_exp.paid_by_user_id)
    group by s.settlement_expense_id
  loop
    select * into v_settle_exp
    from public.expenses
    where id = v_link.settle_id
      and expense_type = 'settlement'
    for update;

    if found and v_link.settled_paise > 0 then
      if v_settle_exp.total_paise <= v_link.settled_paise then
        delete from public.expenses where id = v_settle_exp.id;
      else
        update public.expenses
           set total_paise = v_settle_exp.total_paise - v_link.settled_paise
         where id = v_settle_exp.id;
      end if;
    end if;
  end loop;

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
        v_actor_name || ' deleted "' || v_exp.title || '" (' || public.format_paise_inr(v_exp.total_paise) || ').',
        v_exp.total_paise
      );
    end loop;
  end if;

  return jsonb_build_object('deleted', true, 'id', v_exp.id);
end;
$$;

grant execute on function public.delete_expense_with_audit(uuid) to authenticated;

-- Clean up any existing orphaned per-split settlements left behind by prior split deletions
do $$
begin
  perform set_config('outlays.allow_owner_delete', '1', true);
  delete from public.expenses e
  where e.expense_type = 'settlement'
    and e.title like '% settled %'
    and not exists (
      select 1 from public.expense_splits s where s.settlement_expense_id = e.id
    )
    and not exists (
      select 1 from public.settlement_requests r where r.expense_id = e.id
    );
end $$;

notify pgrst, 'reload schema';

commit;
