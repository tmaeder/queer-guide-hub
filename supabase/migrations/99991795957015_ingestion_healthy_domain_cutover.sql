-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795957015 with no repo file — the signature of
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
-- Evidence-gated expansion. Event canaries exposed a pre-existing geographic
-- resolver conflict, so events retain the guarded original hourly schedules.
UPDATE public.admin_automations SET enabled=false,lifecycle_state='paused',updated_at=now()
WHERE slug='event_ingestion_queue' AND enabled;

DO $cutover$
DECLARE c record;
BEGIN
 FOR c IN SELECT * FROM api_private.ingestion_domain_controls
  WHERE domain IN('venue','personality','news','marketplace') AND validation_ids IS NOT NULL LOOP
  -- Fresh installations and environments without a completed canary stay off.
  IF coalesce(cardinality(c.validation_ids),0)=0 THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM unnest(c.validation_ids) id
   LEFT JOIN api_private.ingestion_domain_queue q ON q.staging_id=id
   WHERE q.staging_id IS NULL OR q.generation>q.processed_generation
    OR q.stage_cursor<>0 OR q.last_error IS NOT NULL OR q.lease_expires_at>now()) THEN
   RAISE EXCEPTION 'Unhealthy or incomplete canary for %',c.domain;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.admin_automation_runs r
   WHERE r.automation_slug=c.parent_slug AND r.status='success'
    AND coalesce((r.summary->>'more')::boolean,true)=false
    AND coalesce((r.summary->>'deferred')::boolean,true)=false
    AND r.summary->'cohort' @> to_jsonb(c.validation_ids)) THEN
   RAISE EXCEPTION 'No successful complete canary run for %',c.domain;
  END IF;
  UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL,
   batch_size=2,max_batches_per_hour=30 WHERE domain=c.domain;
 END LOOP;
END $cutover$;
-- Recovery is bounded; new writes enqueue immediately. Live source DAGs retain
-- ownership, and all existing review/model budgets and child pause flags apply.
SELECT public.reconcile_ingestion_domain_queue(500);

-- Preserve the old propagation drain's work for already committed listings.
INSERT INTO api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)
SELECT s.id,'marketplace',s.created_at FROM public.ingestion_staging s
JOIN public.marketplace_listings l ON l.id=s.target_record_id
JOIN api_private.ingestion_domain_controls c ON c.domain='marketplace' AND c.validation_ids IS NULL
JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
WHERE s.target_table='marketplace_listings' AND s.disposition='committed'
 AND s.review_status='approved' AND s.classification_result @> '{"lgbti_relevant":true}'
 AND l.lgbti_relevance_score IS NULL AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
ORDER BY s.created_at,s.id LIMIT 500 ON CONFLICT DO NOTHING;
SELECT public.dispatch_ingestion_domain_queue();
;
