-- Verify contracts against the deployed schema; this transaction writes no rows.
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $verify$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['admin_automation_maintenance', 'admin_automation_maintenance_snapshot', 'admin_counts_cache', 'admin_review_queue_counts', 'admin_review_queue_top', 'bluesky_bot_posts', 'city_localities', 'city_place_class_probe', 'city_quality_snapshots', 'entity_bluesky_mentions', 'entity_category_evidence', 'event_gap_queue', 'event_quality_description_clusters', 'event_quality_image_clusters', 'event_quality_worker_leases', 'foursquare_api_budget', 'foursquare_categories', 'foursquare_place_redirects', 'foursquare_sync_state', 'geo_address_terminal_outcomes', 'geo_boundary_region_map', 'governance_remediation_items', 'governance_remediation_runs', 'marketplace_category_junk_audit', 'marketplace_governance_resolutions', 'marketplace_link_check_claims', 'marketplace_source_quality_snapshots', 'marketplace_taxonomy_validation_corpus', 'marketplace_variant_extract_claims', 'redirect_workspaces', 'tag_entity_candidate_reviews', 'tag_entity_class_probe', 'tag_image_link_retirement', 'venue_category_source_tag_noise', 'venue_category_source_tags'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t) THEN RAISE EXCEPTION 'Missing backend policy: %',t; END IF;
  IF has_table_privilege('anon',format('public.%I',t),'SELECT') OR has_table_privilege('authenticated',format('public.%I',t),'SELECT') THEN RAISE EXCEPTION 'Backend table browser grant: %',t; END IF;
  IF NOT has_table_privilege('service_role',format('public.%I',t),'SELECT') THEN RAISE EXCEPTION 'Backend access lost: %',t; END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['milestones_backup_20260721', 'person_gate_demoted_20260721', 'unified_tag_assignments_backup_20260916'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=format('public.%I',t)::regclass AND contype='p' AND convalidated) THEN RAISE EXCEPTION 'Missing backup PK: %',t; END IF;
 END LOOP;
END $verify$;

DO $indexes$
DECLARE missing text;
BEGIN
 SELECT string_agg(format('%I.%I:%I',n.nspname,t.relname,k.conname),', ') INTO missing
 FROM pg_constraint k JOIN pg_class t ON t.oid=k.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE k.contype='f' AND n.nspname IN('public','private','redirect_internal')
 AND NOT EXISTS(SELECT 1 FROM pg_index i
  JOIN pg_class ic ON ic.oid=i.indexrelid JOIN pg_am am ON am.oid=ic.relam
  WHERE i.indrelid=k.conrelid AND i.indisvalid AND i.indisready
    AND am.amname='btree'
    AND k.conkey=(string_to_array(i.indkey::text,' ')::smallint[])[1:array_length(k.conkey,1)]);
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing FK coverage: %',missing; END IF;
 IF EXISTS(SELECT 1 FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid
   WHERE ic.relname LIKE 'idx_fk_%' AND ic.relname ~ '_[0-9a-f]{8}$' AND NOT i.indisvalid) THEN
  RAISE EXCEPTION 'An incomplete concurrent index build remains';
 END IF;
 IF has_table_privilege('anon','redirect_internal.workspace_owners','SELECT')
  OR has_table_privilege('authenticated','redirect_internal.workspace_owners','SELECT') THEN
  RAISE EXCEPTION 'Client access to private workspace ownership data';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='redirect_internal' AND tablename='workspace_owners' AND roles=ARRAY['service_role']::name[]) THEN
  RAISE EXCEPTION 'Missing private backend policy';
 END IF;
END $indexes$;

-- Prove each reported backend table still rejects both browser roles.
DO $clients$
DECLARE r text; t text; blocked boolean;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  FOREACH t IN ARRAY ARRAY['public.city_localities', 'public.geo_boundary_region_map', 'public.event_quality_image_clusters', 'public.marketplace_variant_extract_claims', 'public.city_place_class_probe', 'public.marketplace_link_check_claims', 'public.admin_counts_cache', 'public.marketplace_category_junk_audit', 'public.foursquare_api_budget', 'public.marketplace_taxonomy_validation_corpus', 'public.foursquare_categories', 'public.foursquare_place_redirects', 'public.foursquare_sync_state', 'public.marketplace_source_quality_snapshots', 'public.redirect_workspaces', 'public.tag_entity_class_probe', 'public.entity_bluesky_mentions', 'public.event_quality_description_clusters', 'public.event_quality_worker_leases', 'public.venue_category_source_tags', 'public.venue_category_source_tag_noise', 'public.admin_automation_maintenance_snapshot', 'public.admin_automation_maintenance', 'public.tag_entity_candidate_reviews', 'public.tag_image_link_retirement', 'public.governance_remediation_runs', 'public.governance_remediation_items', 'public.geo_address_terminal_outcomes', 'public.marketplace_governance_resolutions', 'public.admin_review_queue_top', 'public.admin_review_queue_counts', 'public.entity_category_evidence', 'public.city_quality_snapshots', 'public.event_gap_queue', 'public.bluesky_bot_posts', 'redirect_internal.workspace_owners'] LOOP
   blocked:=false;
   BEGIN
    EXECUTE format('SET LOCAL ROLE %I',r);
    EXECUTE format('SELECT 1 FROM %s LIMIT 1',t::regclass);
   EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
   RESET ROLE;
   IF NOT blocked THEN RAISE EXCEPTION '% unexpectedly accessed %',r,t; END IF;
  END LOOP;
 END LOOP;
END $clients$;
ROLLBACK;
