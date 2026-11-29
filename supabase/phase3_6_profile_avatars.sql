-- ============================================================================
-- SplitFeed: Google Default Profile Pictures & Gallery Upload Storage
-- ============================================================================

-- 1. Add avatar_url column to public.profiles and backfill from Google OAuth metadata
alter table public.profiles add column if not exists avatar_url text;

update public.profiles p
set avatar_url = coalesce(
  u.raw_user_meta_data ->> 'avatar_url',
  u.raw_user_meta_data ->> 'picture'
)
from auth.users u
where p.id = u.id
  and p.avatar_url is null
  and coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture') is not null;

-- 2. Update handle_new_user() to capture Google profile picture automatically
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
  v_avatar_url text;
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
  v_avatar_url := coalesce(
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'picture'
  );

  if exists (
    select 1 from public.profiles p
    where p.normalized_handle = v_handle and p.id <> new.id
  ) then
    v_handle := v_base_handle || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  insert into public.profiles (
    id, display_name, handle, normalized_handle,
    phone, normalized_phone, email, normalized_email,
    avatar_url, onboarded
  )
  values (
    new.id, v_name, '@' || v_handle, v_handle,
    new.phone, v_phone, new.email, v_email,
    v_avatar_url, false
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    normalized_email = coalesce(excluded.normalized_email, public.profiles.normalized_email),
    phone = coalesce(excluded.phone, public.profiles.phone),
    normalized_phone = coalesce(excluded.normalized_phone, public.profiles.normalized_phone),
    avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url);

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 3. Directory search v2 including avatar_url
create or replace function public.search_registered_users_v2(p_query text)
returns table (
  user_id uuid,
  display_name text,
  handle text,
  avatar_id text,
  avatar_url text,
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
    p.avatar_url,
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

revoke execute on function public.search_registered_users_v2(text) from public, anon;
grant execute on function public.search_registered_users_v2(text) to authenticated;

-- 4. Public Supabase Storage Bucket for Custom Gallery Avatars
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- Storage RLS: public read, user-scoped insert/update/delete (upsert requires SELECT + INSERT + UPDATE)
create policy "avatars_public_select"
  on storage.objects for select
  using (bucket_id = 'avatars');

create policy "avatars_user_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "avatars_user_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "avatars_user_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
