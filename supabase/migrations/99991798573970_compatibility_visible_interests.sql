-- Compatibility scores are directly callable by signed-in members, not just
-- inside discovery. Hidden fields must not affect the score or its ranking.
-- Retain the explicitly shared people-interest signal only. Do not use
-- private-sensitive identity, saves, checkins, attendance, trips, groups,
-- relationship or home-location overlap, or rarity based on private picks.
-- The score is now the percentage overlap (Jaccard) of mutually visible,
-- active people-interest sets. An empty/unavailable set scores zero.
-- Existing wrapper and grants remain unchanged. No data is modified.
create or replace function api_private.compute_compatibility(p_viewer uuid, p_candidate uuid)
returns integer
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  viewer_settings jsonb;
  candidate_settings jsonb;
  viewer_is_test boolean;
  candidate_is_test boolean;
  viewer_visibility text;
  candidate_visibility text;
  viewer_interest_visibility text;
  candidate_interest_visibility text;
  is_friend boolean;
  viewer_interests jsonb;
  candidate_interests jsonb;
  common_count integer;
  union_count integer;
begin
  -- No unauthenticated or service-role impersonation. All discovery callers
  -- retain the signed-in viewer's auth.uid().
  if auth.uid() is null or p_viewer is distinct from auth.uid()
     or p_candidate is null or p_viewer = p_candidate then
    return 0;
  end if;
  if public.intimate_is_blocked(p_viewer, p_candidate) then return 0; end if;

  select coalesce(p.privacy_settings, '{}'::jsonb), coalesce(p.is_test_account, false)
    into viewer_settings, viewer_is_test
    from public.profiles p where p.user_id = p_viewer;
  if not found then return 0; end if;
  select coalesce(p.privacy_settings, '{}'::jsonb), coalesce(p.is_test_account, false)
    into candidate_settings, candidate_is_test
    from public.profiles p where p.user_id = p_candidate;
  if not found then return 0; end if;
  if candidate_is_test and not viewer_is_test then return 0; end if;
  if jsonb_typeof(viewer_settings) <> 'object' or jsonb_typeof(candidate_settings) <> 'object' then
    return 0;
  end if;

  -- Mirror the canonical public-profile visibility and legacy boolean
  -- mapping, without reading unrelated hidden fields or granting an admin
  -- override. Unknown visibility settings fail closed.
  viewer_visibility := coalesce(viewer_settings ->> 'profile_visibility', 'public');
  candidate_visibility := coalesce(candidate_settings ->> 'profile_visibility', 'public');
  if viewer_visibility = 'true' then viewer_visibility := 'public'; end if;
  if candidate_visibility = 'true' then candidate_visibility := 'public'; end if;
  is_friend := public.are_friends(p_viewer, p_candidate);
  if viewer_visibility not in ('public', 'community', 'friends')
     or candidate_visibility not in ('public', 'community', 'friends')
     or ((viewer_visibility = 'friends' or candidate_visibility = 'friends') and not is_friend) then
    return 0;
  end if;

  viewer_interest_visibility := public.resolve_profile_field_visibility(
    viewer_settings, 'interests_visibility', 'interests_public', 'community');
  candidate_interest_visibility := public.resolve_profile_field_visibility(
    candidate_settings, 'interests_visibility', 'interests_public', 'community');
  if viewer_interest_visibility not in ('public', 'community', 'friends')
     or candidate_interest_visibility not in ('public', 'community', 'friends')
     or ((viewer_interest_visibility = 'friends' or candidate_interest_visibility = 'friends') and not is_friend) then
    return 0;
  end if;

  -- Canonical member-interest projection excludes private/inactive terms and
  -- inactive tags. Evaluate only after both audience gates. Slugs are the
  -- same visible values used by the member profile, and are deduplicated.
  viewer_interests := api_private.shared_interest_slugs(p_viewer);
  candidate_interests := api_private.shared_interest_slugs(p_candidate);
  with a as (
    select distinct x from jsonb_array_elements_text(viewer_interests) t(x) where x is not null
  ), b as (
    select distinct x from jsonb_array_elements_text(candidate_interests) t(x) where x is not null
  ), shared as (select x from a intersect select x from b),
     combined as (select x from a union select x from b)
  select (select count(*) from shared), (select count(*) from combined)
    into common_count, union_count;
  if union_count = 0 then return 0; end if;
  return round(common_count::numeric * 100 / union_count)::integer;
exception when data_exception then
  -- A malformed legacy visibility value must not become an error oracle.
  return 0;
end;
$function$;

comment on function api_private.compute_compatibility(uuid, uuid) is
  'Percentage overlap of mutually shared active people interests. Hidden or unavailable candidates, blocked pairs and hidden interests contribute zero.';
