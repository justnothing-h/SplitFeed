-- ============================================================================
-- SplitFeed: Require Valid Registered Users Only (Block New Shadow Friends)
-- Safe for existing rows; rejects any new INSERT with linked_user_id IS NULL.
-- ============================================================================

create or replace function public.enforce_valid_registered_friend()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.linked_user_id is null then
    raise exception 'Only registered SplitFeed users can be added as friends (shadow profiles are disabled).';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_friends_require_registered on public.friends;
create trigger trg_friends_require_registered
  before insert on public.friends
  for each row execute procedure public.enforce_valid_registered_friend();
