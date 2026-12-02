-- Geography backlog: also re-verify cities whose country check never ran.
--
-- run_geo_reverify_review_backlog required checks.country_match = 'true'. Measured 2026-11-30 23:10
-- UTC: 107 open geography cases ("No corroborated settlement classification", checked 2026-10-12)
-- have country_match NULL -- the country check never ran because the city has no coordinates.
-- They stayed in review although geo_cms_verify, run today, records them as 'missing'
-- ("Coordinates are missing"), which is the true state and not a review state; a dry run on 10
-- gave 9 'missing' and 1 'review' (no country boundary match), which stays human.
--
-- The selector now accepts country_match true OR NULL. False stays excluded (it re-verifies to
-- 'review' and would loop). Everything else is unchanged from 99991796073730.

create or replace function api_private.run_geo_reverify_review_backlog(p_limit integer default 120)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
 v_ids uuid[];
 v_id uuid;
 v_out jsonb := '{}'::jsonb;
 v_status text;
 v_before text;
begin
 select coalesce(array_agg(pid), '{}') into v_ids from (
  select distinct g.id pid, v.checked_at
  from public.admin_review_cases ac
  join public.geo_places g on g.id = (ac.item->'meta'->>'place_id')::uuid
  join public.cities c on c.id = g.city_id and c.duplicate_of_id is null
  join public.geo_cms_verifications v on v.place_id = g.id
  where ac.active and 'geography' = any(ac.source_keys) and ac.item->'meta' ? 'place_id'
   and g.place_type = 'city' and g.duplicate_of_id is null
   and v.status in ('review','stale')
   -- true, or never checked (NULL): geo_cms_verify then records the real outcome -- for a city
   -- without coordinates that is 'missing', which is not a review state. A false match stays
   -- excluded: re-verifying it returns 'review' again and would be re-selected every run.
   and coalesce(v.checks->>'country_match','true') = 'true'
   and (jsonb_typeof(v.checks->'distance_to_city_m') is distinct from 'number'
        or (v.checks->>'distance_to_city_m')::numeric <= 50000)
   and public.geo_cms_classification_issue(g.id) is null
  order by v.checked_at nulls first, g.id
  limit greatest(1, least(coalesce(p_limit, 120), 500))
 ) x;

 foreach v_id in array v_ids loop
  select status into v_before from public.geo_cms_verifications where place_id = v_id;
  perform api_private.geo_cms_verify(v_id);
  select status into v_status from public.geo_cms_verifications where place_id = v_id;
  -- Counted by review_autonomy_signals (reason prefix 'autonomy_').
  insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
  values ('geo_place', v_id, 'autonomy_geo_unresolved_reverified',
   jsonb_build_object('verification_status', v_before),
   jsonb_build_object('verification_status', v_status));
  v_out := v_out || jsonb_build_object(coalesce(v_status,'missing'),
    coalesce((v_out->>coalesce(v_status,'missing'))::int, 0) + 1);
 end loop;

 return jsonb_build_object('examined', cardinality(v_ids), 'statuses', v_out);
end $fn$;

revoke all on function api_private.run_geo_reverify_review_backlog(integer) from public, anon, authenticated;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('api_private.run_geo_reverify_review_backlog(integer)'::regprocedure),
  '--[^' || chr(10) || ']*', '', 'g');
begin
 if position('coalesce(v.checks->>''country_match'',''true'') = ''true''' in v_src) = 0 then
  raise exception 'P1 failed: never-checked countries are not selected';
 end if;
 if position('geo_cms_classification_issue(g.id) is null' in v_src) = 0
  or position('autonomy_geo_unresolved_reverified' in v_src) = 0 then
  raise exception 'P2 failed: the selector lost a guard or the repair log';
 end if;
 if has_function_privilege('authenticated', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE') then
  raise exception 'P3 failed: the backlog runner is client-callable';
 end if;
end $verify$;
