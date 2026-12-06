-- Friend count (and mutual friends) for the profile Overview.
--
-- The profile's "N friends" tile counted public.user_relationships from the
-- browser. The SELECT policy on that table only shows rows the viewer is part
-- of, so on anyone else's profile the count was 0 or 1 — correct only on your
-- own profile. Counting another user's friends needs a definer function.
--
-- This function returns counts only, never ids or names: a friend list is an
-- outing risk, a number is not. It applies the same gates as
-- get_public_profile_safe (block, profile_visibility) plus the
-- privacy_settings.social_visibility tier ("Friends and groups counts",
-- default community), which until now was only enforced on the client.
--
-- Returns NULL when the viewer may not see the counts.
--   friends: accepted friend rows in either direction, excluding friends the
--            owner has blocked or been blocked by.
--   mutual:  friends shared by viewer and owner; null for anon and for the
--            owner's own view.

create or replace function public.get_user_social_counts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer   uuid := auth.uid();
  v_ps       jsonb;
  v_profile  text;
  v_social   text;
  v_is_owner boolean;
  v_is_admin boolean;
  v_friend   boolean := false;
  v_friends  integer;
  v_mutual   integer;
begin
  if p_user_id is null then
    return null;
  end if;

  select coalesce(p.privacy_settings, '{}'::jsonb)
    into v_ps
    from public.profiles p
   where p.user_id = p_user_id;

  if not found then
    return null;
  end if;

  v_is_owner := v_viewer is not null and v_viewer = p_user_id;
  v_is_admin := public.has_role_jwt('admin'::public.app_role);

  -- Block in either direction hides everything (same as get_public_profile_safe).
  if v_viewer is not null and not v_is_owner and not v_is_admin
     and exists (
       select 1 from public.user_relationships ur
        where ur.relationship_type = 'block'
          and ((ur.user_id = p_user_id and ur.target_user_id = v_viewer)
            or (ur.user_id = v_viewer and ur.target_user_id = p_user_id))
     ) then
    return null;
  end if;

  if v_viewer is not null and not v_is_owner then
    v_friend := public.are_friends(v_viewer, p_user_id);
  end if;

  if not (v_is_owner or v_is_admin) then
    -- Whole-profile visibility first.
    v_profile := coalesce(v_ps ->> 'profile_visibility', 'public');
    if v_profile = 'false' then v_profile := 'private'; end if;
    if v_profile = 'true'  then v_profile := 'public';  end if;

    if v_profile = 'private'
       or (v_profile = 'community' and v_viewer is null)
       or (v_profile = 'friends' and not v_friend) then
      return null;
    end if;

    -- Then the counts' own tier.
    v_social := public.resolve_profile_field_visibility(
      v_ps, 'social_visibility', 'social_public', 'community');

    if not (v_social = 'public'
            or (v_social = 'community' and v_viewer is not null)
            or (v_social = 'friends' and v_friend)) then
      return null;
    end if;
  end if;

  with owner_friends as (
    select case when ur.user_id = p_user_id then ur.target_user_id else ur.user_id end as friend_id
      from public.user_relationships ur
     where ur.relationship_type = 'friend'
       and ur.status = 'accepted'
       and (ur.user_id = p_user_id or ur.target_user_id = p_user_id)
  ),
  visible_friends as (
    select distinct f.friend_id
      from owner_friends f
     where not exists (
       select 1 from public.user_relationships b
        where b.relationship_type = 'block'
          and ((b.user_id = p_user_id and b.target_user_id = f.friend_id)
            or (b.user_id = f.friend_id and b.target_user_id = p_user_id))
     )
  )
  select count(*)::int,
         case
           when v_viewer is null or v_is_owner then null
           else count(*) filter (
             where vf.friend_id <> v_viewer
               and public.are_friends(v_viewer, vf.friend_id)
           )::int
         end
    into v_friends, v_mutual
    from visible_friends vf;

  return jsonb_build_object('friends', v_friends, 'mutual', v_mutual);
end;
$function$;

comment on function public.get_user_social_counts(uuid) is
  'Friend count + mutual-friend count for the profile Overview. Counts only, '
  'never ids. Gated by block, profile_visibility and social_visibility; NULL '
  'when the viewer may not see them.';

revoke all on function public.get_user_social_counts(uuid) from public;
grant execute on function public.get_user_social_counts(uuid) to anon, authenticated, service_role;

do $verify$
declare
  v_def boolean;
begin
  select p.prosecdef into v_def
    from pg_proc p
   where p.oid = 'public.get_user_social_counts(uuid)'::regprocedure;

  if not coalesce(v_def, false) then
    raise exception 'get_user_social_counts must be SECURITY DEFINER';
  end if;

  -- A nonexistent user returns NULL rather than raising.
  if public.get_user_social_counts('00000000-0000-0000-0000-000000000000'::uuid) is not null then
    raise exception 'get_user_social_counts must return NULL for an unknown user';
  end if;
end
$verify$;
