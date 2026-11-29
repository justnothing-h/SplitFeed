-- ============================================================================
-- SplitFeed: Unique User Registration, Directory Search & Two-Way Friend Sync
-- ============================================================================

-- 1. Unique indexes on public.profiles (prevents duplicate handles, phones, emails)
create unique index if not exists uidx_profiles_norm_handle
  on public.profiles (normalized_handle)
  where normalized_handle is not null;

create unique index if not exists uidx_profiles_norm_phone
  on public.profiles (normalized_phone)
  where normalized_phone is not null;

create unique index if not exists uidx_profiles_norm_email
  on public.profiles (normalized_email)
  where normalized_email is not null;

-- Prevent adding the same registered user twice in friends
create unique index if not exists uidx_friends_owner_linked
  on public.friends (owner_id, linked_user_id)
  where linked_user_id is not null;

-- 2. Auto-disambiguate default handle on signup so handle_new_user never collides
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
  v_base_handle text;
  v_handle text;
begin
  v_email := public.normalize_email(new.email);
  v_phone := public.normalize_phone(new.phone);
  v_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(coalesce(new.email, new.phone, 'SplitUser'), '@', 1)
  );
  v_base_handle := coalesce(
    public.normalize_handle(coalesce(new.raw_user_meta_data ->> 'handle', v_name)),
    'user'
  );
  v_handle := v_base_handle;

  if exists (
    select 1 from public.profiles p
    where p.normalized_handle = v_handle and p.id <> new.id
  ) then
    v_handle := v_base_handle || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  insert into public.profiles (
    id, display_name, handle, normalized_handle,
    phone, normalized_phone, email, normalized_email, onboarded
  )
  values (
    new.id, v_name, '@' || v_handle, v_handle,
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

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 3. Automatic Two-Way Reciprocal Friend Link Trigger
create or replace function public.ensure_reciprocal_friend_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_prof public.profiles%rowtype;
begin
  if new.linked_user_id is null or new.linked_user_id = new.owner_id then
    return new;
  end if;

  if not exists (
    select 1 from public.friends rf
    where rf.owner_id = new.linked_user_id
      and rf.linked_user_id = new.owner_id
  ) then
    select * into v_owner_prof from public.profiles where id = new.owner_id;
    if found then
      insert into public.friends (
        owner_id, name, contact_value,
        normalized_phone, normalized_email, normalized_handle,
        avatar_id, accent_color, linked_user_id
      ) values (
        new.linked_user_id,
        v_owner_prof.display_name,
        coalesce(v_owner_prof.handle, v_owner_prof.email, v_owner_prof.phone, '@friend'),
        v_owner_prof.normalized_phone,
        v_owner_prof.normalized_email,
        v_owner_prof.normalized_handle,
        v_owner_prof.avatar_id,
        v_owner_prof.accent_color,
        v_owner_prof.id
      )
      on conflict do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.ensure_reciprocal_friend_link() from public, anon, authenticated;

drop trigger if exists trg_friends_ensure_reciprocal on public.friends;
create trigger trg_friends_ensure_reciprocal
  after insert or update of linked_user_id on public.friends
  for each row execute procedure public.ensure_reciprocal_friend_link();

-- 4. RPC: Check if @handle is available for the current user
create or replace function public.check_handle_available(p_handle text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select case
    when public.normalize_handle(p_handle) is null then false
    else not exists (
      select 1 from public.profiles p
      where p.normalized_handle = public.normalize_handle(p_handle)
        and p.id <> (select auth.uid())
    )
  end;
$$;

revoke execute on function public.check_handle_available(text) from public, anon;
grant execute on function public.check_handle_available(text) to authenticated;

-- 5. RPC: Search registered SplitFeed users by name, @handle, email, or phone
create or replace function public.search_registered_users(p_query text)
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_id text,
  accent_color text,
  contact_hint text,
  already_added boolean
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
    p.accent_color,
    coalesce(p.handle, p.email, p.phone, '') as contact_hint,
    exists (
      select 1 from public.friends f
      where f.owner_id = (select auth.uid())
        and f.linked_user_id = p.id
    ) as already_added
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
  order by p.created_at asc
  limit 12;
$$;

revoke execute on function public.search_registered_users(text) from public, anon;
grant execute on function public.search_registered_users(text) to authenticated;
