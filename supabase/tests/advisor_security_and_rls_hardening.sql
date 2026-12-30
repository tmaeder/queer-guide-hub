-- Run against a database with advisor_security_and_rls_hardening applied.
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $test$
DECLARE f record; r text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_graphql') THEN
    RAISE EXCEPTION 'Unused GraphQL endpoint has been re-enabled';
  END IF;
  FOR f IN SELECT p.oid, p.oid::regprocedure::text AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname = ANY(ARRAY['match_content_embeddings','intimate_profile_key','prune_satisfied_geo_address_queue','compute_user_missions','zz_dump2','tg_countries_sync_image_assets','marketplace_fill_image_alt_text','marketplace_listings_ensure_merchant','propagate_venue_gate_to_organization','marketplace_record_quality_change','marketplace_rollout_count_event','marketplace_normalize_quality_snapshot','marketplace_worker_registry_alert','cities_merge_redirect','dm_digest_candidates','tg_marketplace_refresh_overview_from_listing','tg_marketplace_refresh_overview_from_link','tg_marketplace_refresh_overview_from_asset','zz_dump3','zz_dump4','zz_dump5'])
  LOOP
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_function_privilege(r,f.oid,'EXECUTE') THEN
        RAISE EXCEPTION '% can execute backend function %',r,f.signature;
      END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role',f.oid,'EXECUTE') THEN
      RAISE EXCEPTION 'Backend lost access to %',f.signature;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname = ANY(ARRAY['logo_platform_domain_matches','medical_code_entity_class_verdict','tag_has_prose','marketplace_subcategory_group','marketplace_subcategory_fine','marketplace_mark_quality_dirty','city_place_class_verdict','website_host','platform_website_class','logo_mark_sha256','logo_mark_denied'])
      AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')) THEN
    RAISE EXCEPTION 'Mutable function search path has returned';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND policyname='brand_storage_public_read') THEN
    RAISE EXCEPTION 'Unnecessary public bucket listing policy has returned';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='redirect_link_customers_customer_key_workspace_unique') THEN
    RAISE EXCEPTION 'Duplicate customer unique index has returned';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='redirect_customer_profiles_customer_key_fkey'
    AND conrelid='public.redirect_customer_profiles'::regclass
    AND conindid='public.redirect_link_customers_pkey'::regclass
    AND convalidated AND condeferrable AND confdeltype='c') THEN
    RAISE EXCEPTION 'Validated, cascading and deferrable customer foreign key was lost';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies p CROSS JOIN LATERAL unnest(p.roles) AS pr(role_name)
    WHERE p.schemaname='public' AND p.tablename=ANY(ARRAY['affiliate_conversions','audit_entity_registry','entity_review_queue','guide_picks','guide_sections','guides','marketplace_listing_variants','milestone_links','milestones','pipeline_explanations','accessibility_attributes','amenities','competitions','cultural_assignments','cultural_claims','cultural_edges','cultural_nodes','cultural_sources','cultural_variants','event_amenities','event_categories','event_personality_links','event_services','event_types','geo_city_profiles','geo_country_profiles','geo_landmark_profiles','geo_places','geo_village_profiles','guide_contributions','guide_participations','kink_categories','kink_items','marketplace_categories','news_categories','personality_adult_attributes','personality_affiliations','personality_claim_sources','personality_tag_review_queue','professions','styleguide_examples','styleguide_rules','styleguide_terms','tag_categories','tag_sources','tag_workbook_steps','tag_workbooks','target_groups','taxonomy_terms','user_events','username_redirects','venue_quality_rollout','venue_services'])
      AND p.permissive='PERMISSIVE'
    GROUP BY p.tablename,pr.role_name,p.cmd HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Consolidated policies overlap again';
  END IF;
  IF NOT has_function_privilege('anon','public.username_available(text)','EXECUTE')
    OR NOT has_function_privilege('anon','public.get_homepage_stats()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.my_missions()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.intimate_get_my_text()','EXECUTE') THEN
    RAISE EXCEPTION 'Required public/member RPC grant was lost';
  END IF;
END $test$;

-- An anonymous request still reads the public taxonomy, while authenticated-only
-- role checks remain unavailable to it. No user records or secrets are returned.
SET LOCAL request.jwt.claims = '{}';
SET LOCAL ROLE anon;
DO $anon$ BEGIN
  PERFORM 1 FROM public.taxonomy_terms LIMIT 1;
  PERFORM 1 FROM public.tag_sources LIMIT 1;
  IF public.tag_sources_staff_read() THEN RAISE EXCEPTION 'Anon passed the staff check'; END IF;
END $anon$;
RESET ROLE;
SET LOCAL request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
SET LOCAL ROLE authenticated;
DO $member$ BEGIN
  IF EXISTS(SELECT 1 FROM public.tag_workbook_answers) OR EXISTS(SELECT 1 FROM public.tag_workbook_progress) THEN
    RAISE EXCEPTION 'An unrelated member can read private workbook data';
  END IF;
  PERFORM 1 FROM public.my_missions();
END $member$;
RESET ROLE;
ROLLBACK;
