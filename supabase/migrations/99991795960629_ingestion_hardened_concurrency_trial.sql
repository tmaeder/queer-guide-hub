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
