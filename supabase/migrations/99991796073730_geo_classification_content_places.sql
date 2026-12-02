-- Geography: a city-vs-subdivision question on a place that holds content is not a review issue.
--
-- After 99991796072315 cleared the 'unresolved' backlog, ~200 geography cases remained whose place
-- audit says 'review' or 'non_city' for a classification reason: the place matched an
-- administrative area, a GeoNames section, an explicit subdivision class, or conflicting
-- settlement/subdivision classes. Hand-read sample (2026-11-30): Noosa Heads, Coolum Beach,
-- Ulladulla, Penguin, Howick, Bad Birnbach, Karsiyaka, Tres Rios -- towns and districts that travellers
-- visit and that carry venues. Wikidata labels many of them "suburb", "Ortsteil" or "district of X".
-- For this site such a place is a destination page whatever its administrative rank; folding its
-- venues into a parent city would make the guide worse, and archiving it would hide real venues.
--
-- So for a place with at least one live venue, event or hotel, these four classification reasons no
-- longer make geo_cms_verify return 'review'; the place verifies as 'country_checked' (country agrees
-- with the coordinate polygon; identity_verified stays false). The audit itself is NOT written:
-- review-city-identity still selects 'review' audits and can still settle or refuse them.
--
-- Unchanged, still 'review':
--   * content-free places (archived by run_review_autonomy_geo_nonplace, or left for a person);
--   * 'Identifier describes a non-settlement' (forests, archaeological sites);
--   * state-level and owner-reviewed audits (any other reason text);
--   * country mismatch and >50 km, which geo_cms_verify checks separately (safety gating reads the
--     country, so these stay human).
--
-- run_geo_reverify_review_backlog now selects by geo_cms_classification_issue(id) IS NULL instead of
-- restating the audit filter, so the selector and the verifier cannot disagree. It keeps the same
-- admin_review_repairs reason ('autonomy_geo_unresolved_reverified') so the sentinel sees one series.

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
  and c.field_provenance->'city_place_audit'->>'fingerprint'=public.geo_cms_fingerprint(p_id)
  and not (
    c.field_provenance->'city_place_audit'->>'reason' in (
      'Administrative area; settlement identity needs corroboration',
      'GeoNames section of populated place; independent municipal status needs corroboration',
      'Settlement and subdivision classifications conflict',
      'Explicit subdivision classification; not an independent city')
    and (exists (select 1 from public.venues v where v.city_id = c.id and v.duplicate_of_id is null)
      or exists (select 1 from public.events e where e.city_id = c.id and e.duplicate_of_id is null)
      or exists (select 1 from public.hotels h where h.city_id = c.id and h.duplicate_of_id is null
                  and h.archived_at is null)));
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
declare v_src text;
begin
 v_src := pg_get_functiondef('public.geo_cms_classification_issue(uuid)'::regprocedure);
 if position('''unresolved''' in v_src) > 0 then
  raise exception 'P1 failed: unresolved is a conflict again';
 end if;
 if position('Identifier describes a non-settlement' in v_src) > 0 then
  raise exception 'P2 failed: non-settlement identifiers must stay a review issue';
 end if;
 if position('public.venues v' in v_src) = 0 then
  raise exception 'P3 failed: the content condition is missing';
 end if;
 v_src := pg_get_functiondef('api_private.run_geo_reverify_review_backlog(integer)'::regprocedure);
 if position('geo_cms_classification_issue(g.id) is null' in v_src) = 0
  or position('autonomy_geo_unresolved_reverified' in v_src) = 0
  or position('country_match' in v_src) = 0 then
  raise exception 'P4 failed: the backlog selector lost a guard';
 end if;
 if has_function_privilege('authenticated', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'api_private.run_geo_reverify_review_backlog(integer)', 'EXECUTE') then
  raise exception 'P5 failed: the backlog runner is client-callable';
 end if;
end $verify$;
