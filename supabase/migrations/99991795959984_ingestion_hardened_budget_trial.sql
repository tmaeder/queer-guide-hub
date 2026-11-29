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
