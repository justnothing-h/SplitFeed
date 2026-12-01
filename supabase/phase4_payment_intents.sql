-- ============================================================================
-- SplitFeed: Trusted Server-Side UPI Payment Intents Ledger
-- Clients may create/read their own PENDING intents, ONLY verified webhooks
-- running with service_role credentials can mark status = 'SUCCESS' + verified_by_webhook.
-- ============================================================================

create table if not exists public.payment_intents (
  id uuid primary key default gen_random_uuid(),
  tx_ref text not null unique check (tx_ref ~ '^[A-Za-z0-9]{4,35}$'),
  owner_user_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid references public.friends(id) on delete set null,
  amount_paise integer not null check (amount_paise > 0 and amount_paise <= 10000000),
  currency text not null default 'INR' check (currency = 'INR'),
  provider text not null default 'psp_webhook',
  status text not null default 'PENDING' check (status in ('PENDING', 'SUCCESS', 'FAILED')),
  utr text,
  failure_reason text,
  verified_by_webhook boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_intents_owner on public.payment_intents (owner_user_id, created_at desc);

alter table public.payment_intents enable row level security;

drop policy if exists "payment_intents_select_own" on public.payment_intents;
create policy "payment_intents_select_own"
  on public.payment_intents for select
  to authenticated
  using (auth.uid() = owner_user_id);

-- Authenticated users may only initialize PENDING unverified intents;
-- no UPDATE policy is granted to authenticated clients so they can never self-verify SUCCESS.
drop policy if exists "payment_intents_insert_pending_own" on public.payment_intents;
create policy "payment_intents_insert_pending_own"
  on public.payment_intents for insert
  to authenticated
  with check (
    auth.uid() = owner_user_id
    and status = 'PENDING'
    and verified_by_webhook = false
  );
