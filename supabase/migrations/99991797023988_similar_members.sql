-- Members with things in common: a ranked list WITH the reasons.
--
-- The match engine already exists (compute_compatibility, people_discovery),
-- but it returns a number and three counts. A reader sees "82% match" and has
-- no idea why, and the global pool only holds profiles set to public or
-- community, while signup sets every profile to private. So almost nobody was
-- in the pool, and nobody could see why someone was.
--
-- This adds:
--   1. An opt-in, profiles.privacy_settings.show_in_similar (default off).
--      A member is in the pool if their profile is public/community OR they
--      switched this on. A private member who opts in is shown as a basic
--      card only (name, username, avatar) plus the reasons below.
--   2. similar_members(p_limit): ranked candidates with concrete reasons:
--      shared vibes, languages, hobbies, causes, home city, plus COUNTS of
--      shared places, events, trip destinations, groups and friends.
--
-- What is never named in a reason (outing safety):
--   * kink-adjacent vibes (kink, cruisy, leather) -- they still count toward
--     the aggregate score, which is not invertible to a single selection;
--   * venue, event and trip names -- only counts. A check-in at a sauna or a
--     trip to a criminalising country must not be shown to a stranger;
--   * a home city in a high-risk country (location_is_high_risk);
--   * gender identity, pronouns, orientation, looking_for, kink lists.
--
-- Ranking = api_private.compute_compatibility (unchanged) + a shared-language
-- bonus (2 per language, max 4). A candidate with no nameable reason at all is
-- dropped, so the list never shows a stranger "for no reason".

-- 1. Implementation (definer, outside the Data API).
create or replace function api_private.similar_members(p_limit int default 24)
returns table (
  user_id uuid,
  display_name text,
  username text,
  avatar_url text,
  score int,
  reasons jsonb
)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
-- The OUT columns (user_id, score, ...) share names with columns selected
-- below; without this a call raises 42702 at RUN time, not at create time.
#variable_conflict use_column
declare
  v_viewer uuid := (select auth.uid());
begin
  if v_viewer is null then
    return;
  end if;

  return query
  with me as (
    select
      coalesce(case when jsonb_typeof(p.interests) = 'array' then p.interests end, '[]'::jsonb) as interests,
      coalesce(case when jsonb_typeof(p.languages) = 'array' then p.languages end, '[]'::jsonb) as languages,
      coalesce(p.hobbies, '{}'::text[]) as hobbies,
      coalesce(p.causes_supported, '{}'::text[]) as causes,
      (select utp.home_city_id from public.user_travel_preferences utp where utp.user_id = v_viewer) as home_city_id
    from public.profiles p
    where p.user_id = v_viewer
  ),
  pool as (
    select p.user_id as cand, p.display_name::text as display_name, p.username::text as username,
           p.avatar_url::text as avatar_url, p.last_active_at,
           coalesce(case when jsonb_typeof(p.interests) = 'array' then p.interests end, '[]'::jsonb) as interests,
           coalesce(case when jsonb_typeof(p.languages) = 'array' then p.languages end, '[]'::jsonb) as languages,
           coalesce(p.hobbies, '{}'::text[]) as hobbies,
           coalesce(p.causes_supported, '{}'::text[]) as causes
    from public.profiles p
    where p.user_id <> v_viewer
      and not api_private.test_account_hidden(p.user_id)
      and not public.intimate_is_blocked(v_viewer, p.user_id)
      and (
        coalesce(p.privacy_settings ->> 'profile_visibility', 'public') in ('public', 'community', 'true')
        or p.privacy_settings ->> 'show_in_similar' = 'true'
      )
    order by p.last_active_at desc nulls last
    limit 300
  ),
  facts as (
    select
      pool.*,
      array(
        select e from jsonb_array_elements_text(pool.interests) e
        intersect
        select e from me, jsonb_array_elements_text(me.interests) e
      ) filter_vibes,
      array(
        select e from jsonb_array_elements_text(pool.languages) e
        intersect
        select e from me, jsonb_array_elements_text(me.languages) e
      ) as langs,
      array(select unnest(pool.hobbies) intersect select unnest(me.hobbies) from me) as hobbies_shared,
      array(select unnest(pool.causes) intersect select unnest(me.causes) from me) as causes_shared,
      (
        select c.name::text
        from public.user_travel_preferences utp
        join public.cities c on c.id = utp.home_city_id
        cross join me
        where utp.user_id = pool.cand
          and utp.home_city_id = me.home_city_id
          and not public.location_is_high_risk(c.country_id, c.id)
      ) as home_city,
      (
        (select count(*) from (
          select f.venue_id from public.venue_favorites f where f.user_id = v_viewer
          intersect select f.venue_id from public.venue_favorites f where f.user_id = pool.cand) s)
      + (select count(*) from (
          select f.city_id from public.city_favorites f where f.user_id = v_viewer
          intersect select f.city_id from public.city_favorites f where f.user_id = pool.cand) s)
      + (select count(*) from (
          select c.venue_id from public.venue_checkins c where c.user_id = v_viewer
          intersect select c.venue_id from public.venue_checkins c where c.user_id = pool.cand) s)
      )::int as places,
      (select count(*) from (
        select a.event_id from public.event_attendees a
        where a.user_id = v_viewer and a.status in ('going', 'interested')
        intersect
        select a.event_id from public.event_attendees a
        where a.user_id = pool.cand and a.status in ('going', 'interested')) s)::int as events,
      (select count(distinct t1.primary_city_id)
       from public.trips t1
       join public.trips t2 on t2.primary_city_id = t1.primary_city_id
       where t1.owner_id = v_viewer and t2.owner_id = pool.cand
         and t1.primary_city_id is not null)::int as trips,
      (select count(*) from (
        select g.group_id from public.group_memberships g where g.user_id = v_viewer
        intersect select g.group_id from public.group_memberships g where g.user_id = pool.cand) s)::int as groups,
      (select count(*) from (
        select r.target_user_id as fid from public.user_relationships r
          where r.user_id = v_viewer and r.relationship_type = 'friend' and r.status = 'accepted'
        union
        select r.user_id from public.user_relationships r
          where r.target_user_id = v_viewer and r.relationship_type = 'friend' and r.status = 'accepted') vf
       join (
        select r.target_user_id as fid from public.user_relationships r
          where r.user_id = pool.cand and r.relationship_type = 'friend' and r.status = 'accepted'
        union
        select r.user_id from public.user_relationships r
          where r.target_user_id = pool.cand and r.relationship_type = 'friend' and r.status = 'accepted') cf
       using (fid))::int as friends
    from pool
  ),
  shaped as (
    select
      f.cand, f.display_name, f.username, f.avatar_url, f.last_active_at, f.langs,
      array(
        select v from unnest(f.filter_vibes) v
        where v not in ('kink', 'cruisy', 'leather')
      ) as vibes,
      f.hobbies_shared, f.causes_shared, f.home_city,
      f.places, f.events, f.trips, f.groups, f.friends
    from facts f
  ),
  reasoned as (
    select
      s.*,
      jsonb_strip_nulls(jsonb_build_array(
        case when cardinality(s.vibes) > 0
          then jsonb_build_object('kind', 'vibes', 'items', to_jsonb(s.vibes[1:3])) end,
        case when cardinality(s.langs) > 0
          then jsonb_build_object('kind', 'languages', 'items', to_jsonb(s.langs[1:3])) end,
        case when s.home_city is not null
          then jsonb_build_object('kind', 'home_city', 'items', jsonb_build_array(s.home_city)) end,
        case when cardinality(s.hobbies_shared) > 0
          then jsonb_build_object('kind', 'hobbies', 'items', to_jsonb(s.hobbies_shared[1:3])) end,
        case when cardinality(s.causes_shared) > 0
          then jsonb_build_object('kind', 'causes', 'items', to_jsonb(s.causes_shared[1:3])) end,
        case when s.friends > 0 then jsonb_build_object('kind', 'friends', 'count', s.friends) end,
        case when s.groups  > 0 then jsonb_build_object('kind', 'groups',  'count', s.groups)  end,
        case when s.events  > 0 then jsonb_build_object('kind', 'events',  'count', s.events)  end,
        case when s.trips   > 0 then jsonb_build_object('kind', 'trips',   'count', s.trips)   end,
        case when s.places  > 0 then jsonb_build_object('kind', 'places',  'count', s.places)  end
      )) as raw_reasons
    from shaped s
  )
  select
    r.cand,
    r.display_name,
    r.username,
    r.avatar_url,
    least(
      api_private.compute_compatibility(v_viewer, r.cand) + least(cardinality(r.langs) * 2, 4),
      100
    )::int as score,
    (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(r.raw_reasons) x
     where x <> 'null'::jsonb) as reasons
  from reasoned r
  where exists (select 1 from jsonb_array_elements(r.raw_reasons) x where x <> 'null'::jsonb)
  order by score desc, r.last_active_at desc nulls last, r.cand
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
end;
$fn$;

-- 2. Public entry point (invoker), same shape as member_cards.
create or replace function public.similar_members(p_limit int default 24)
returns table (
  user_id uuid,
  display_name text,
  username text,
  avatar_url text,
  score int,
  reasons jsonb
)
language sql
stable
set search_path to ''
as $fn$ select * from api_private.similar_members(p_limit => $1) $fn$;

revoke all on function api_private.similar_members(int) from public, anon;
revoke all on function public.similar_members(int) from public, anon;
grant execute on function api_private.similar_members(int) to authenticated;
grant execute on function public.similar_members(int) to authenticated;

-- Postconditions.
do $verify$
declare
  v_src text := pg_get_functiondef('api_private.similar_members(int)'::regprocedure);
begin
  if has_function_privilege('anon', 'public.similar_members(int)', 'EXECUTE')
     or has_function_privilege('anon', 'api_private.similar_members(int)', 'EXECUTE') then
    raise exception 'similar_members must not be executable by anon';
  end if;
  if not has_function_privilege('authenticated', 'public.similar_members(int)', 'EXECUTE') then
    raise exception 'similar_members must be executable by authenticated';
  end if;
  if position('intimate_is_blocked' in v_src) = 0 then
    raise exception 'similar_members lost its block filter';
  end if;
  if position('test_account_hidden' in v_src) = 0 then
    raise exception 'similar_members lost its test-account filter';
  end if;
  if position($q$'kink', 'cruisy', 'leather'$q$ in v_src) = 0 then
    raise exception 'similar_members no longer withholds kink-adjacent vibes from reasons';
  end if;
  if position('location_is_high_risk' in v_src) = 0 then
    raise exception 'similar_members no longer withholds high-risk home cities';
  end if;
  -- Without a JWT, auth.uid() is null and the function returns nothing.
  if exists (select 1 from public.similar_members(5)) then
    raise exception 'similar_members returned rows with no signed-in viewer';
  end if;
end
$verify$;
