-- resolve_username: @handle -> user id, for the shareable profile URL /u/:username
-- (profile QR codes).
--
-- A direct profiles read cannot do this: RLS hides friends-only and private
-- profiles from non-friends, so a stranger scanning a friends-only member's
-- code would be told the handle does not exist, while /user/:id would show
-- them the basic card (name, avatar, Add friend) that get_public_profile_safe
-- returns to every signed-in member. This resolves under the same rules as
-- that card: members only, never a test account the viewer cannot see, never
-- across a block. A renamed handle resolves during its 90-day
-- username_redirects window. It returns an id, nothing else.

create or replace function api_private.resolve_username(p_username text)
returns uuid
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  viewer uuid := auth.uid();
  handle text := lower(btrim(coalesce(p_username, ''), ' @'));
  target uuid;
  test_account boolean;
begin
  if viewer is null or handle = '' then
    return null;
  end if;

  select p.user_id, p.is_test_account into target, test_account
  from public.profiles p
  where p.username = handle;

  if target is null then
    select r.user_id into target
    from public.username_redirects r
    where r.old_username = handle and r.expires_at > now();
    select p.is_test_account into test_account
    from public.profiles p
    where p.user_id = target;
  end if;

  if target is null or target = viewer then
    return target;
  end if;

  if coalesce(test_account, false) and not api_private.viewer_sees_test_accounts() then
    return null;
  end if;

  if not public.has_role_jwt('admin'::public.app_role) and exists (
    select 1 from public.user_relationships ur
    where ur.relationship_type = 'block'
      and ur.status = 'accepted'
      and ((ur.user_id = target and ur.target_user_id = viewer)
        or (ur.user_id = viewer and ur.target_user_id = target))
  ) then
    return null;
  end if;

  return target;
end;
$function$;

create or replace function public.resolve_username(p_username text)
returns uuid
language sql
stable
set search_path to ''
as $function$select api_private.resolve_username(p_username => $1)$function$;

revoke all on function api_private.resolve_username(text) from public, anon;
revoke all on function public.resolve_username(text) from public, anon;
grant execute on function api_private.resolve_username(text) to authenticated, service_role;
grant execute on function public.resolve_username(text) to authenticated, service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.resolve_username(text)', 'EXECUTE') then
    raise exception 'resolve_username must not be callable by anon';
  end if;
  if not has_function_privilege('authenticated', 'public.resolve_username(text)', 'EXECUTE') then
    raise exception 'resolve_username must be callable by signed-in members';
  end if;
end
$verify$;
