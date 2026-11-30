-- Log each geography re-verification to admin_review_repairs.
--
-- 99991796072315 merged before this logging landed. review_autonomy_signals counts machine work by
-- admin_review_repairs rows with a reason prefix 'autonomy_'; without them the re-verification of the
-- unresolved-classification backlog is invisible to that sentinel. Same function body, plus one insert
-- per place: reason 'autonomy_geo_unresolved_reverified', previous/next verification status.
-- The audit status is still not written, so review-city-identity keeps selecting these cities.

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
   and coalesce(v.checks->>'country_match','') = 'true'
   and (jsonb_typeof(v.checks->'distance_to_city_m') is distinct from 'number'
        or (v.checks->>'distance_to_city_m')::numeric <= 50000)
   and coalesce(c.field_provenance->'city_place_audit'->>'status','') not in ('non_city','review')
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
begin
 if position('autonomy_geo_unresolved_reverified' in pg_get_functiondef('api_private.run_geo_reverify_review_backlog(integer)'::regprocedure)) = 0 then
  raise exception 'P1 failed: the backlog runner does not log its repairs';
 end if;
 if has_function_privilege('authenticated', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE') then
  raise exception 'P2 failed: the backlog runner is client-callable';
 end if;
end $verify$;
