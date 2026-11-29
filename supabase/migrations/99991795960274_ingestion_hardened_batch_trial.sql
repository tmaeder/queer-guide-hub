-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795960274 with no repo file — the signature of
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
-- Increase only the healthy news cohort. Marketplace's SQL checkpoint is still
-- cooling down, and its model-containing cohorts remain limited to two.
DO $batch$
DECLARE v_healthy integer;
BEGIN
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE domain='news' AND last_error IS NOT NULL) THEN
  RAISE EXCEPTION 'News queue has errors';END IF;
 SELECT count(*) FILTER(WHERE r.status='success' AND r.summary->>'more'='false'
  AND r.summary->>'deferred'='false' AND r.finished_at-r.started_at<interval '15 seconds'
  AND f.lease_token IS NOT NULL) INTO v_healthy
 FROM(SELECT * FROM public.admin_automation_runs WHERE automation_slug='news_ingestion_queue'
  ORDER BY started_at DESC LIMIT 3)r
 LEFT JOIN api_private.ingestion_finalization_receipts f ON f.lease_token::text=r.summary#>>'{queue,receipt_token}';
 IF v_healthy<>3 THEN RAISE EXCEPTION 'News has not completed three healthy receipt-backed runs';END IF;
 UPDATE api_private.ingestion_domain_controls SET batch_size=3
 WHERE domain='news' AND validation_ids IS NULL AND max_batches_per_hour=40 AND batch_size=2;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected news trial state';END IF;
END $batch$;
SELECT public.dispatch_ingestion_domain_queue();
;
