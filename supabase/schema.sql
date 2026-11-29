-- ============================================================================
-- SplitFeed Phase 2: Supabase PostgreSQL Schema, RLS & Atomic RPCs
-- Copy & paste this entire script into your Supabase SQL Editor and click Run.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Normalization helpers for Shadow Profile matching ----------------------
create or replace function public.normalize_phone(p_input text)
returns text
language sql
immutable
as $$
  select case
    when p_input is null or btrim(p_input) = '' then null
    when length(regexp_replace(p_input, '\D', '', 'g')) >= 10
      then right(regexp_replace(p_input, '\D', '', 'g'), 10)
    else nullif(regexp_replace(p_input, '\D', '', 'g'), '')
  end;
$$;

create or replace function public.normalize_email(p_input text)
returns text
language sql
immutable
as $$
  select nullif(lower(btrim(p_input)), '');
$$;

create or replace function public.normalize_handle(p_input text)
returns text
language sql
immutable
as $$
  select nullif(lower(regexp_replace(btrim(p_input), '^@+', '')), '');
$$;

-- 2. Tables ------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'New User',
  handle text,
  normalized_handle text,
  phone text,
  normalized_phone text,
  email text,
  normalized_email text,
  avatar_id text not null default 'prism',
  accent_color text not null default '#CCFF00',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_norm_phone on public.profiles (normalized_phone);
create index if not exists idx_profiles_norm_email on public.profiles (normalized_email);
create index if not exists idx_profiles_norm_handle on public.profiles (normalized_handle);

create table if not exists public.friends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  contact_value text not null,
  normalized_phone text,
  normalized_email text,
  normalized_handle text,
  avatar_id text not null default 'orb',
  accent_color text not null default '#00F0FF',
  linked_user_id uuid references public.profiles(id) on delete set null,
  is_shadow boolean generated always as (linked_user_id is null) stored,
  created_at timestamptz not null default now()
);

create index if not exists idx_friends_owner on public.friends (owner_id);
create index if not exists idx_friends_linked on public.friends (linked_user_id);
create index if not exists idx_friends_shadow_phone on public.friends (normalized_phone) where linked_user_id is null;
create index if not exists idx_friends_shadow_email on public.friends (normalized_email) where linked_user_id is null;
create index if not exists idx_friends_shadow_handle on public.friends (normalized_handle) where linked_user_id is null;

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null default 'FOOD',
  expense_type text not null check (expense_type in ('solo', 'split', 'settlement')),
  expense_date date not null default current_date,
  expense_time text not null default '12:00 PM',
  total_paise integer not null check (total_paise > 0),
  split_mode text not null default 'equal' check (split_mode in ('equal', 'exact', 'percent')),
  paid_by_user_id uuid references public.profiles(id) on delete set null,
  paid_by_friend_id uuid references public.friends(id) on delete set null,
  recipient_user_id uuid references public.profiles(id) on delete set null,
  recipient_friend_id uuid references public.friends(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_expenses_created_by on public.expenses (created_by);
create index if not exists idx_expenses_date on public.expenses (expense_date desc, created_at desc);

create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  friend_id uuid references public.friends(id) on delete set null,
  amount_paise integer not null check (amount_paise >= 0)
);

create index if not exists idx_expense_splits_expense on public.expense_splits (expense_id);
create index if not exists idx_expense_splits_user on public.expense_splits (user_id);
create index if not exists idx_expense_splits_friend on public.expense_splits (friend_id);

-- 3. Triggers: Auto-create Profile & Auto-resolve Friends -------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_email text;
  v_phone text;
  v_handle text;
begin
  v_email := public.normalize_email(new.email);
  v_phone := public.normalize_phone(new.phone);
  v_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(coalesce(new.email, new.phone, 'SplitUser'), '@', 1)
  );
  v_handle := public.normalize_handle(coalesce(new.raw_user_meta_data ->> 'handle', v_name));

  insert into public.profiles (
    id, display_name, handle, normalized_handle,
    phone, normalized_phone, email, normalized_email, onboarded
  )
  values (
    new.id, v_name, '@' || coalesce(v_handle, 'user'), v_handle,
    new.phone, v_phone, new.email, v_email, false
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    normalized_email = coalesce(excluded.normalized_email, public.profiles.normalized_email),
    phone = coalesce(excluded.phone, public.profiles.phone),
    normalized_phone = coalesce(excluded.normalized_phone, public.profiles.normalized_phone);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Keep normalized columns synced on profiles update
create or replace function public.sync_profile_normalized_fields()
returns trigger
language plpgsql
as $$
begin
  new.normalized_phone := public.normalize_phone(new.phone);
  new.normalized_email := public.normalize_email(new.email);
  new.normalized_handle := public.normalize_handle(new.handle);
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_normalize on public.profiles;
create trigger trg_profiles_normalize
  before insert or update on public.profiles
  for each row execute procedure public.sync_profile_normalized_fields();

-- When adding a friend, auto-normalize contact & immediately link if user already exists
create or replace function public.prepare_friend_shadow_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_matched_uid uuid;
begin
  if new.contact_value like '%@%' and new.contact_value not like '@%' then
    new.normalized_email := public.normalize_email(new.contact_value);
  elsif new.contact_value like '@%' then
    new.normalized_handle := public.normalize_handle(new.contact_value);
  else
    new.normalized_phone := public.normalize_phone(new.contact_value);
    if new.normalized_phone is null then
      new.normalized_handle := public.normalize_handle(new.contact_value);
    end if;
  end if;

  if new.linked_user_id is null then
    select p.id into v_matched_uid
    from public.profiles p
    where p.id <> new.owner_id
      and (
        (new.normalized_phone is not null and p.normalized_phone = new.normalized_phone)
        or (new.normalized_email is not null and p.normalized_email = new.normalized_email)
        or (new.normalized_handle is not null and p.normalized_handle = new.normalized_handle)
      )
    limit 1;

    if v_matched_uid is not null then
      new.linked_user_id := v_matched_uid;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_friends_prepare_shadow on public.friends;
create trigger trg_friends_prepare_shadow
  before insert or update on public.friends
  for each row execute procedure public.prepare_friend_shadow_link();

-- 4. RLS Helper & Policies (Recursion-free via SECURITY DEFINER) ----------
create or replace function public.is_expense_participant(p_expense_id uuid, p_uid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.expenses e
    where e.id = p_expense_id
      and (
        e.created_by = p_uid
        or e.paid_by_user_id = p_uid
        or e.recipient_user_id = p_uid
        or exists (
          select 1
          from public.expense_splits s
          where s.expense_id = e.id
            and s.user_id = p_uid
        )
      )
  );
$$;

alter table public.profiles enable row level security;
alter table public.friends enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;

-- Profiles policies
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Friends policies
drop policy if exists "friends_select_own_or_linked" on public.friends;
create policy "friends_select_own_or_linked"
  on public.friends for select
  to authenticated
  using (auth.uid() = owner_id or auth.uid() = linked_user_id);

drop policy if exists "friends_insert_own" on public.friends;
create policy "friends_insert_own"
  on public.friends for insert
  to authenticated
  with check (auth.uid() = owner_id);

drop policy if exists "friends_update_own" on public.friends;
create policy "friends_update_own"
  on public.friends for update
  to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "friends_delete_own" on public.friends;
create policy "friends_delete_own"
  on public.friends for delete
  to authenticated
  using (auth.uid() = owner_id);

-- Expenses policies
drop policy if exists "expenses_select_participant" on public.expenses;
create policy "expenses_select_participant"
  on public.expenses for select
  to authenticated
  using (public.is_expense_participant(id, auth.uid()));

drop policy if exists "expenses_insert_creator" on public.expenses;
create policy "expenses_insert_creator"
  on public.expenses for insert
  to authenticated
  with check (auth.uid() = created_by);

drop policy if exists "expenses_update_participant" on public.expenses;
create policy "expenses_update_participant"
  on public.expenses for update
  to authenticated
  using (public.is_expense_participant(id, auth.uid()));

drop policy if exists "expenses_delete_creator" on public.expenses;
create policy "expenses_delete_creator"
  on public.expenses for delete
  to authenticated
  using (auth.uid() = created_by or auth.uid() = paid_by_user_id);

-- Expense Splits policies
drop policy if exists "splits_select_participant" on public.expense_splits;
create policy "splits_select_participant"
  on public.expense_splits for select
  to authenticated
  using (public.is_expense_participant(expense_id, auth.uid()));

drop policy if exists "splits_mutate_participant" on public.expense_splits;
create policy "splits_mutate_participant"
  on public.expense_splits for all
  to authenticated
  using (public.is_expense_participant(expense_id, auth.uid()))
  with check (public.is_expense_participant(expense_id, auth.uid()));

-- 5. RPC: Claim Shadow Profiles on Login/Onboarding ------------------------
create or replace function public.claim_shadow_profiles()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_friend record;
  v_owner_prof public.profiles%rowtype;
  v_claimed_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    return 0;
  end if;

  for v_friend in
    select f.*
    from public.friends f
    where f.linked_user_id is null
      and f.owner_id <> v_uid
      and (
        (v_prof.normalized_phone is not null and f.normalized_phone = v_prof.normalized_phone)
        or (v_prof.normalized_email is not null and f.normalized_email = v_prof.normalized_email)
        or (v_prof.normalized_handle is not null and f.normalized_handle = v_prof.normalized_handle)
      )
  loop
    update public.friends
      set linked_user_id = v_uid
      where id = v_friend.id;

    update public.expense_splits
      set user_id = v_uid
      where friend_id = v_friend.id
        and user_id is null;

    update public.expenses
      set paid_by_user_id = v_uid
      where paid_by_friend_id = v_friend.id
        and paid_by_user_id is null;

    update public.expenses
      set recipient_user_id = v_uid
      where recipient_friend_id = v_friend.id
        and recipient_user_id is null;

    -- Create reciprocal friend row for the claiming user so the adder appears in their Stories bar
    if not exists (
      select 1 from public.friends rf
      where rf.owner_id = v_uid and rf.linked_user_id = v_friend.owner_id
    ) then
      select * into v_owner_prof from public.profiles where id = v_friend.owner_id;
      if found then
        insert into public.friends (
          owner_id, name, contact_value,
          normalized_phone, normalized_email, normalized_handle,
          avatar_id, accent_color, linked_user_id
        ) values (
          v_uid,
          v_owner_prof.display_name,
          coalesce(v_owner_prof.phone, v_owner_prof.email, v_owner_prof.handle, '@friend'),
          v_owner_prof.normalized_phone,
          v_owner_prof.normalized_email,
          v_owner_prof.normalized_handle,
          v_owner_prof.avatar_id,
          v_owner_prof.accent_color,
          v_owner_prof.id
        );
      end if;
    end if;

    v_claimed_count := v_claimed_count + 1;
  end loop;

  return v_claimed_count;
end;
$$;

-- 6. Atomic RPC: create_expense_with_splits ---------------------------------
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

  -- Enforce strict integer-paise sum invariant for non-settlements
  if p_expense_type <> 'settlement' then
    select coalesce(sum((elem ->> 'amount_paise')::integer), 0)
    into v_split_sum
    from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb)) as elem;

    if v_split_sum <> p_total_paise then
      raise exception 'Split sum (%) does not match total_paise (%)', v_split_sum, p_total_paise;
    end if;
  end if;

  -- Resolve payer user_id (supports both real users and shadow friends)
  if p_paid_by_is_you then
    v_paid_by_user_id := v_uid;
  elsif p_paid_by_friend_id is not null then
    select f.linked_user_id into v_paid_by_user_id
    from public.friends f
    where f.id = p_paid_by_friend_id;
  end if;

  -- Resolve recipient user_id (for settlements)
  if p_recipient_is_you is true then
    v_recipient_user_id := v_uid;
  elsif p_recipient_friend_id is not null then
    select f.linked_user_id into v_recipient_user_id
    from public.friends f
    where f.id = p_recipient_friend_id;
  end if;

  if p_expense_id is not null then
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
      and public.is_expense_participant(id, v_uid)
    returning id into v_expense_id;

    if v_expense_id is null then
      raise exception 'Expense not found or access denied';
    end if;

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

  -- Insert atomic split rows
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

  return jsonb_build_object(
    'expense_id', v_expense_id,
    'total_paise', p_total_paise,
    'status', 'ok'
  );
end;
$$;
