-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795959984 with no repo file — the signature of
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
-- News is healthy but exhausted the initial adoption budget. Add ten claims
-- without raising batch size or concurrency; keep marketplace unchanged while
-- its independent native commit timeout recovers at the saved checkpoint.
DO $budget$
DECLARE v_healthy integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='news_ingestion_queue' AND enabled) THEN
  RAISE EXCEPTION 'News queue is paused';END IF;
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE domain='news' AND last_error IS NOT NULL) THEN
  RAISE EXCEPTION 'News queue has errors';END IF;
 SELECT count(*) FILTER(WHERE status='success') INTO v_healthy FROM(
  SELECT status FROM public.admin_automation_runs WHERE automation_slug='news_ingestion_queue'
  ORDER BY started_at DESC LIMIT 5) recent;
 IF v_healthy<>5 THEN RAISE EXCEPTION 'News has not completed five healthy runs';END IF;
 UPDATE api_private.ingestion_domain_controls SET max_batches_per_hour=40
 WHERE domain='news' AND validation_ids IS NULL AND batch_size=2;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected news adoption limits';END IF;
END $budget$;
SELECT public.dispatch_ingestion_domain_queue();
;
