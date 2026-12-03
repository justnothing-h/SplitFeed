-- ============================================================================
-- SplitFeed Two-Step Mutual Settlement Approval Schema & Atomic RPCs
-- Step 1: Party A initiates/requests settlement -> creates PENDING_COUNTERPARTY.
-- Step 2: Party B (the OTHER participant only) approves -> atomically records
--         settled expense + audit log + notification, clearing balance for both.
-- ============================================================================

create table if not exists public.settlement_requests (
  id uuid primary key default gen_random_uuid(),
  initiator_user_id uuid not null references public.profiles(id) on delete cascade,
  counterparty_user_id uuid not null references public.profiles(id) on delete cascade,
  payer_user_id uuid not null references public.profiles(id) on delete cascade,
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  amount_paise integer not null check (amount_paise > 0 and amount_paise <= 10000000),
  method text not null check (method in ('upi', 'cash')),
  tx_ref text,
  utr text,
  note text,
  status text not null default 'PENDING_COUNTERPARTY' check (
    status in ('PENDING_COUNTERPARTY', 'APPROVED', 'REJECTED', 'CANCELLED')
  ),
  expense_id uuid references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint chk_two_distinct_parties check (initiator_user_id <> counterparty_user_id)
);

create index if not exists idx_settlement_req_parties
  on public.settlement_requests (counterparty_user_id, initiator_user_id, created_at desc);

alter table public.settlement_requests enable row level security;

-- Participants may inspect their own requests; all state transitions run through SECURITY DEFINER RPCs
drop policy if exists "settlement_req_select_participant" on public.settlement_requests;
create policy "settlement_req_select_participant"
  on public.settlement_requests for select
  to authenticated
  using (auth.uid() = initiator_user_id or auth.uid() = counterparty_user_id);

-- Step 1 RPC: Initiate settlement request awaiting the other party's approval
create or replace function public.create_settlement_request(
  p_friend_id uuid,
  p_amount_paise integer,
  p_method text,
  p_payer_is_you boolean,
  p_tx_ref text default null,
  p_utr text default null,
  p_note text default null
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
  v_payer_uid uuid;
  v_recipient_uid uuid;
  v_req_id uuid;
  v_method_label text;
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
    raise exception 'Two-step approval requires a registered linked friend account';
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
    null,
    null,
    'settled',
    '⏳ Settlement Approval Needed',
    v_actor_name || ' requested ' || public.format_paise_inr(p_amount_paise) || ' (' || v_method_label || ') settlement. Open SplitFeed to approve.',
    p_amount_paise
  );

  return jsonb_build_object(
    'request_id', v_req_id,
    'status', 'PENDING_COUNTERPARTY'
  );
end;
$$;

-- Step 2 RPC: Counterparty approves -> settles ledger; or counterparty rejects / initiator cancels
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
      '🚫 Settlement Request Cancelled',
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
      '❌ Settlement Declined',
      v_actor_name || ' declined your ' || public.format_paise_inr(v_req.amount_paise) || ' (' || v_method_label || ') settlement request.',
      v_req.amount_paise
    );

    return jsonb_build_object('request_id', v_req.id, 'status', 'REJECTED');
  end if;

  -- Step 2 Approval: strictly only the OTHER party can approve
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
    category,
    expense_type,
    expense_date,
    expense_time,
    total_paise,
    split_mode,
    paid_by_user_id,
    paid_by_friend_id,
    recipient_user_id,
    recipient_friend_id
  ) values (
    v_uid,
    v_payer_name || ' → ' || v_recipient_name || ' (' || v_method_label || ' • 2-Step)',
    'SETTLED',
    'settlement',
    v_today,
    v_time_label,
    v_req.amount_paise,
    'exact',
    v_req.payer_user_id,
    null,
    v_req.recipient_user_id,
    null
  )
  returning id into v_expense_id;

  v_summary := '2-Step Approved (' || v_method_label || ') • Requested by ' || v_initiator_name
    || ', approved by ' || v_actor_name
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
    '✅ Settlement Approved',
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

-- Enable Realtime on settlement_requests
alter table public.settlement_requests replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.settlement_requests;
exception when duplicate_object then null;
end $$;
