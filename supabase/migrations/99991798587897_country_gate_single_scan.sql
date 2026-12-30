-- Evaluate the same ten gates against one consistent profile scan.
CREATE OR REPLACE FUNCTION public.country_quality_gate_checks()
 RETURNS TABLE(gate text, severity text, failures bigint, detail jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with profiles_checked as materialized (select blockers,seo_indexable,healthy_image,locally_hosted,editorial_score,translation_count from public.country_quality_profile)
  select 'country_identity_invalid','critical',count(*),jsonb_build_object('rule','ISO code, slug and canonical identity must be valid')
  from profiles_checked where 'COUNTRY_IDENTITY_INVALID'=any(blockers)
  union all select 'country_region_continent_mismatch','critical',count(*),jsonb_build_object('rule','region must belong to country continent')
  from profiles_checked where 'COUNTRY_REGION_CONTINENT_MISMATCH'=any(blockers)
  union all select 'country_editorial_review_leak','critical',count(*),jsonb_build_object('rule','only published editorial state may expose prose')
  from profiles_checked where 'COUNTRY_EDITORIAL_REVIEW_LEAK'=any(blockers)
  union all select 'country_rights_unaccounted','critical',count(*),jsonb_build_object('rule','fresh rights data or explicit disposition required')
  from profiles_checked where 'COUNTRY_RIGHTS_UNACCOUNTED'=any(blockers)
  union all select 'country_indexability_invalid','critical',count(*),jsonb_build_object('rule','indexable countries must satisfy country_meets_publishability')
  from profiles_checked where 'COUNTRY_INDEXABILITY_INVALID'=any(blockers)
  union all select 'country_link_mismatch','critical',count(*),jsonb_build_object('rule','child and parent country foreign keys must agree')
  from profiles_checked where 'COUNTRY_LINK_MISMATCH'=any(blockers)
  union all select 'country_image_repeated_failure','critical',count(*),jsonb_build_object('rule','indexable cover may not fail two consecutive probes')
  from profiles_checked where seo_indexable and not healthy_image
  union all select 'country_import_provenance_missing','critical',count(*),jsonb_build_object('rule','canonical country rows require field provenance')
  from public.countries where duplicate_of_id is null and field_provenance='{}'::jsonb
  union all select 'country_image_not_local','high',count(*),jsonb_build_object('rule','indexable covers should be locally hosted or reviewed')
  from profiles_checked where seo_indexable and not locally_hosted
  union all select 'country_translation_backlog','high',count(*),jsonb_build_object('rule','published canonical descriptions require all ten target locales')
  from profiles_checked where seo_indexable and editorial_score=100 and translation_count<10

$function$;
