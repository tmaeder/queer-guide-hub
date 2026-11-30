-- Geography: an UNRESOLVED place class is missing evidence, not a conflict. Close those cases.
--
-- geo_cms_classification_issue() returned the city's place audit whenever its status was
-- non_city, review OR unresolved, and geo_cms_verify() forces any such place to status 'review'.
-- 'unresolved' means research found no source either way. Treating it like a conflict kept 619
-- cities in the review queue forever (measured 2026-11-30): research is exhausted (7-8 attempts,
-- mostly missing_source), 612 of them carry venues or events (median population ~21k), so they are
-- real places and archiving would be wrong, and a person has no more evidence than the machine.
--
-- After this change an unresolved city verifies as 'country_checked': the country agrees with the
-- coordinate polygon (what safety gating reads), identity_verified stays false. Nothing about the
-- city itself is written. The audit keeps its 'unresolved' status, so review-city-identity can
-- still settle it later when Wikidata, coordinates, country and name agree.
--
-- Still a conflict, still 'review': audit 'non_city' (explicit subdivision) and 'review'
-- (settlement/subdivision disagreement, administrative area, GeoNames section). Country mismatch
-- and >50 km checks in geo_cms_verify are unchanged.
--
-- Backlog: re-verifying is ~0.33 s per place (geo_cms_verify rebuilds the full record), so ~800
-- places cannot go in one statement. run_geo_reverify_review_backlog(p_limit) re-verifies cities
-- that have an open geography case, a 'review'/'stale' verification, a matching country, and an
-- audit that is not a conflict. Cron every 5 minutes, 120 places. It
-- selects nothing once the backlog is gone, and a place that verifies back to 'review' is not
-- picked again (its country/audit filter fails), so it cannot loop. The cases themselves close on
-- the next review_worklist_refresh (*/5), which rebuilds them from the source view;
-- reconcile_admin_review_cases is staff-only and is deliberately not called here.
--
-- Dry run on prod (rolled back): 20 places, 12 'No corroborated settlement classification' ->
-- country_checked, positive audits -> country_checked, conflicts stayed 'review'; 6.5 s.

CREATE OR REPLACE FUNCTION public.geo_cms_classification_issue(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
select c.field_provenance->'city_place_audit'
from public.cities c
where c.id=p_id and c.duplicate_of_id is null
  and not (coalesce(c.shell_status,'')='ghost' and c.seo_indexable is false
    and coalesce(c.enrichment_status#>>'{disposition,state}','')='not_a_city')
  and c.field_provenance->'city_place_audit'->>'status' in ('non_city','review')
  and c.field_provenance->'city_place_audit'->>'fingerprint'=public.geo_cms_fingerprint(p_id);
$function$;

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
  perform api_private.geo_cms_verify(v_id);
  select status into v_status from public.geo_cms_verifications where place_id = v_id;
  v_out := v_out || jsonb_build_object(coalesce(v_status,'missing'),
    coalesce((v_out->>coalesce(v_status,'missing'))::int, 0) + 1);
 end loop;

 return jsonb_build_object('examined', cardinality(v_ids), 'statuses', v_out);
end $fn$;

revoke all on function api_private.run_geo_reverify_review_backlog(integer) from public, anon, authenticated;

select cron.schedule('geo_reverify_review_backlog', '2-59/5 * * * *',
 'set statement_timeout=''110s''; select api_private.run_geo_reverify_review_backlog(120);');

do $verify$
declare v_src text;
begin
 v_src := pg_get_functiondef('public.geo_cms_classification_issue(uuid)'::regprocedure);
 if position('''unresolved''' in v_src) > 0 then
  raise exception 'P1 failed: unresolved is still treated as a classification conflict';
 end if;
 if position('''non_city'',''review''' in v_src) = 0 then
  raise exception 'P2 failed: non_city / review are no longer conflicts';
 end if;
 if has_function_privilege('authenticated', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE') then
  raise exception 'P3 failed: the backlog runner is client-callable';
 end if;
 if not exists (select 1 from cron.job where jobname = 'geo_reverify_review_backlog' and active) then
  raise exception 'P4 failed: the backlog cron is not scheduled';
 end if;
end $verify$;
