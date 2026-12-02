-- Geography: a city-vs-subdivision classification is never a review issue, content or not.
--
-- 99991796073730 exempted four classification reasons when the place carried venues, events or
-- hotels. The ~52 content-free places it left (measured 2026-11-30) are all shell_status 'ghost'
-- and seo_indexable false: already out of search and the sitemap, so their class has no reader
-- impact. Many are real towns (Cox's Bazar, Natore, Chandpur; Dubai and Sao Paulo districts), so
-- archive_city_as_nonplace ("not a city") would be a false claim. With content they are destination
-- pages (73730); without content they are invisible; in neither case does a person's answer change
-- anything a reader sees.
--
-- Still a review issue: 'Identifier describes a non-settlement' (forests, sites), state-level and
-- owner-reviewed audits (other reason text). Country mismatch and >50 km are checked separately by
-- geo_cms_verify and stay human. run_review_autonomy_geo_nonplace keeps archiving content-free
-- 'non_city' cities from the audit itself; it does not read this function. The audit is still not
-- written, so review-city-identity still selects these cities.
--
-- run_geo_reverify_review_backlog (*/5) picks the newly exempt places up on its next run.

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
  and coalesce(c.field_provenance->'city_place_audit'->>'reason', '') <> all (array[
      'Administrative area; settlement identity needs corroboration',
      'GeoNames section of populated place; independent municipal status needs corroboration',
      'Settlement and subdivision classifications conflict',
      'Explicit subdivision classification; not an independent city']);
$function$;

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
 if position('<> all (array[' in v_src) = 0 then
  raise exception 'P3 failed: the classification exemption is missing';
 end if;
 -- Non-settlement audits must still be flagged (positive control on live data, when any exist).
 if exists (select 1 from public.cities c where c.duplicate_of_id is null
             and c.field_provenance->'city_place_audit'->>'reason' = 'Identifier describes a non-settlement; verify the record identity'
             and c.field_provenance->'city_place_audit'->>'status' in ('non_city','review')
             and c.field_provenance->'city_place_audit'->>'fingerprint' = public.geo_cms_fingerprint(c.id)
             and public.geo_cms_classification_issue(c.id) is null
             and not (coalesce(c.shell_status,'')='ghost' and c.seo_indexable is false
               and coalesce(c.enrichment_status#>>'{disposition,state}','')='not_a_city')) then
  raise exception 'P4 failed: a non-settlement audit is no longer a review issue';
 end if;
end $verify$;
