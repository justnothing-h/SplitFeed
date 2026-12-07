/**
 * Outlays Phase 8: Device Push Subscriptions + Full Original-Log Settlement Reconciliation
 * Safe & idempotent (non-destructive CREATE IF NOT EXISTS + CREATE OR REPLACE).
 */

begin;

-- 1. Push Subscriptions table for Android / iOS / Desktop Web Push
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  platform text not null default 'web',
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Users read own push subscriptions'
  ) then
    create policy "Users read own push subscriptions"
      on public.push_subscriptions
      for select
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Users insert own push subscriptions'
  ) then
    create policy "Users insert own push subscriptions"
      on public.push_subscriptions
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Users update own push subscriptions'
  ) then
    create policy "Users update own push subscriptions"
      on public.push_subscriptions
      for update
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Users delete own push subscriptions'
  ) then
    create policy "Users delete own push subscriptions"
      on public.push_subscriptions
      for delete
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end $$;

-- 2. Upgrade settle_split_member so settling an individual share appends a 'settled' audit log on the original entry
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

-- 3. Upgrade respond_settlement_request so Step 2 approval ALSO updates & marks settled original split logs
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
    created_by,
    title,
    note,
    category,
    expense_type,
    expense_date,
    expense_time,
    total_paise,
    split_mode,
    paid_by_user_id,
    paid_by_friend_id,
    recipient_user_id,
    recipient_friend_id,
    verification_status,
    verified_by_user_ids,
    is_locked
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

  -- Compute post-settlement bilateral net between payer and recipient across verified entries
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
    -- Net balance between both parties is zero: mark all open shared split shares settled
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
    -- Partial settlement: settle oldest directional shares up to amount_paise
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
