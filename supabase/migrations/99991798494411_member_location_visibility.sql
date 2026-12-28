-- A member's location reaches lists and search only when they share it.
--
-- privacy_settings.location_visibility (public | community | friends | private) was
-- applied on the profile page only (get_public_profile_safe). The member directory, the
-- friends lists and member search read profiles.location directly, so a member who hid
-- their location was still listed with city and country, and could be found by it.
--
-- These two functions are what those surfaces read instead. Both ask
-- get_public_profile_safe per member, so profile visibility, blocks, hidden test
-- accounts and the location setting are the same rule as on the profile page.
--
-- Direct read access to profiles.location is withdrawn in a SECOND migration, once the
-- frontend that stops selecting the column is live: revoking it here would break the
-- directory and the friends lists for every open tab until it reloads.

create or replace function public.member_locations(p_user_ids uuid[])
returns table (user_id uuid, location text)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.user_id, s.location
    from (
      select pr.user_id,
             api_private.get_public_profile_safe(pr.user_id) ->> 'location' as location
        from public.profiles pr
       where (select auth.uid()) is not null
         and pr.user_id = any ((p_user_ids)[1:200])
         and nullif(btrim(pr.location), '') is not null
    ) s
   where nullif(btrim(s.location), '') is not null;
$function$;

comment on function public.member_locations(uuid[]) is
  'City and country for member lists, per viewer: only what get_public_profile_safe '
  'shows this viewer (privacy_settings.location_visibility). At most 200 ids.';

-- Ids for the directory's location filter and free-text search. A location the viewer
-- may not see must not be findable either, or the filter would give it away.
-- The newest 200 text matches are checked. strpos, not LIKE: % and _ are plain text.
create or replace function public.member_ids_by_location(p_query text)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $function$
  select c.user_id
    from (
      select pr.user_id
        from public.profiles pr
       where (select auth.uid()) is not null
         and nullif(btrim(p_query), '') is not null
         and strpos(lower(pr.location), lower(btrim(p_query))) > 0
         and public.resolve_profile_field_visibility(
               coalesce(pr.privacy_settings, '{}'::jsonb),
               'location_visibility', 'location_public', 'public') <> 'private'
       order by pr.created_at desc
       limit 200
    ) c
   where coalesce(api_private.get_public_profile_safe(c.user_id) ->> 'location', '') <> '';
$function$;

comment on function public.member_ids_by_location(text) is
  'Member ids whose location contains the text AND is visible to this viewer. '
  'Same audience rule as member_locations.';

revoke all on function public.member_locations(uuid[]) from public, anon;
revoke all on function public.member_ids_by_location(text) from public, anon;
grant execute on function public.member_locations(uuid[]) to authenticated, service_role;
grant execute on function public.member_ids_by_location(text) to authenticated, service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.member_locations(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.member_ids_by_location(text)', 'EXECUTE') then
    raise exception 'P1 failed: anon can read member locations';
  end if;
  -- A migration has no signed-in viewer, so neither may return anything.
  if exists (select 1 from public.member_locations(
               array(select user_id from public.profiles where location is not null limit 50)))
     or exists (select 1 from public.member_ids_by_location('a')) then
    raise exception 'P2 failed: a location was returned without a signed-in viewer';
  end if;
end
$verify$;
