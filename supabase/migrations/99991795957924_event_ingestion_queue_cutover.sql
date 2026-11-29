-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795957924 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Remove the event canary whitelist only after successful native commits and
-- independently verified canonical geographic links for the whole cohort.
DO $cutover$
DECLARE c record;s record;v_expected uuid;
BEGIN
 SELECT * INTO c FROM api_private.ingestion_domain_controls WHERE domain='event' FOR UPDATE;
 IF c.validation_ids IS NULL OR coalesce(cardinality(c.validation_ids),0)=0 THEN RETURN;END IF;
 IF EXISTS(SELECT 1 FROM unnest(c.validation_ids) id
  LEFT JOIN api_private.ingestion_domain_queue q ON q.staging_id=id
  WHERE q.staging_id IS NULL OR q.generation>q.processed_generation OR q.stage_cursor<>0
   OR q.last_error IS NOT NULL OR q.lease_expires_at>now()) THEN
  RAISE EXCEPTION 'Event canary unfinished or unhealthy';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_automation_runs r
  WHERE r.automation_slug=c.parent_slug AND r.status='success'
   AND r.summary->'cohort' @> to_jsonb(c.validation_ids)
   AND r.summary->>'more'='false' AND r.summary->>'deferred'='false'
   AND (r.summary#>>'{stages,commit,items_succeeded}')::integer=cardinality(c.validation_ids)
   AND (r.summary#>>'{stages,commit,items_failed}')::integer=0) THEN
  RAISE EXCEPTION 'No complete successful native event canary';END IF;
 IF EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations a ON a.slug=f WHERE NOT coalesce(a.enabled,false)) THEN
  RAISE EXCEPTION 'An event stage is paused';END IF;
 FOR s IN SELECT st.*,e.city_id canonical_city,e.country_id canonical_country,
   e.latitude canonical_lat,e.longitude canonical_lng
  FROM public.ingestion_staging st LEFT JOIN public.events e ON e.id=st.target_record_id
  WHERE st.id=ANY(c.validation_ids) LOOP
  IF s.disposition NOT IN('inserted','updated','committed') OR s.error_message IS NOT NULL
   OR s.canonical_city IS NULL OR s.canonical_country IS NULL THEN
   RAISE EXCEPTION 'Event canary has no successful canonical geographic link';END IF;
  SELECT r.city_id INTO v_expected FROM public.city_resolve_or_create(
   p_name=>s.normalized_data#>>'{location,city}',p_country_id=>s.canonical_country,
   p_region_hint=>coalesce(s.normalized_data#>>'{location,state}',s.raw_data#>>'{_embedded,venues,0,state,name}'),
   p_lat=>s.canonical_lat,p_lng=>s.canonical_lng,p_allow_create=>false)r;
  IF v_expected IS NULL OR v_expected IS DISTINCT FROM s.canonical_city THEN
   RAISE EXCEPTION 'Event city disagrees with canonical geographic resolver';END IF;
 END LOOP;
 UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL,batch_size=2,max_batches_per_hour=30 WHERE domain='event';
 UPDATE public.admin_automations SET enabled=true,lifecycle_state='active',updated_at=now() WHERE slug=c.parent_slug;
END $cutover$;
SELECT public.reconcile_ingestion_domain_queue(500);
;
