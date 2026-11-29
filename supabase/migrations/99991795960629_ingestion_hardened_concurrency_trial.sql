-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795960629 with no repo file — the signature of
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
-- After three healthy receipt-backed runs per busy domain, fill two existing
-- worker slots. Keep the global lease ceiling and per-domain exclusion intact.
DO $concurrency$
DECLARE c record;v_healthy integer;
BEGIN
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE last_error IS NOT NULL) THEN
  RAISE EXCEPTION 'Queue errors remain';END IF;
 FOR c IN SELECT * FROM api_private.ingestion_domain_controls WHERE domain IN('news','marketplace') LOOP
  IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug=c.parent_slug AND enabled)
   OR EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations a ON a.slug=f WHERE NOT coalesce(a.enabled,false)) THEN
   RAISE EXCEPTION 'Domain or stage paused: %',c.domain;END IF;
  SELECT count(*) FILTER(WHERE r.status='success' AND r.summary->>'more'='false'
   AND r.summary->>'deferred'='false' AND r.finished_at-r.started_at<interval '25 seconds'
   AND f.lease_token IS NOT NULL) INTO v_healthy
  FROM(SELECT * FROM public.admin_automation_runs WHERE automation_slug=c.parent_slug
   ORDER BY started_at DESC LIMIT 3)r
  LEFT JOIN api_private.ingestion_finalization_receipts f ON f.lease_token::text=r.summary#>>'{queue,receipt_token}';
  IF v_healthy<>3 THEN RAISE EXCEPTION 'Insufficient healthy completion receipts for %',c.domain;END IF;
 END LOOP;
 UPDATE public.admin_automations SET action=action||'{"max_wake_requests":2}'::jsonb,updated_at=now()
 WHERE slug='ingestion_queue_dispatch' AND enabled AND action->>'max_wake_requests'='1';
 IF NOT FOUND THEN RAISE EXCEPTION 'Dispatcher is paused or trial already applied';END IF;
END $concurrency$;
SELECT public.dispatch_ingestion_domain_queue();
;
