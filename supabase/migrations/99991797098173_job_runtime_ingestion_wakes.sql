-- Ingestion worker wakes on the job runtime.
--
-- dispatch_ingestion_domain_queue (cron ingestion_queue_dispatch, every
-- minute, and the tail of reconcile_ingestion_domain_queue) decides how many
-- ingestion-domain-worker calls the domain queue can use, from the registry's
-- max_active_workers / max_wake_requests and the leases already held, and
-- fired that many net.http_post wakes with a 90s pg_net timeout. Nothing read
-- the responses: whether a wake reached the worker, and how it ended, was
-- recorded nowhere.
--
-- The decision is unchanged. The wakes become runtime jobs instead:
--  * one job per wake slot, dedupe key 'ingestion_wake:<n>' for n in
--    1..max_active_workers, so the concurrency limit is also enforced by the
--    runtime's dedupe index and two wakes can still run side by side (an
--    automation-bound job would allow only one);
--  * wake jobs still queued or running count as active workers alongside the
--    leases, since a queued wake holds no lease yet;
--  * no automation and no run row: the worker records its outcome on the
--    domain's parent automation itself (admin_automation_finalize_run). It
--    reads X-Automation-Run-Id when present, and a wake must not send one;
--  * priority 50, ahead of the default 100; one attempt; 120s timeout (the
--    worker stops starting stages after 40s and then has up to 25s to
--    acknowledge the batch).
-- The function returns job ids where it returned request ids.
--
-- The worker's source was not in the repository: it had been deployed from a
-- branch that never merged. It is added in the same change, transcribed from
-- the deployed bundle (version 11). Its automation-run.ts sits beside it
-- rather than in _shared/, where a new file would redeploy every function.
--
-- Patched from the live definition (byte-identical to 99991796026953) with
-- exactly-once replacements, not restated.
--
-- ROLLBACK: re-run the dispatch_ingestion_domain_queue definition from
-- 99991796026953_ingestion_event_news_commit_recovery.sql.

DO $patch$
DECLARE
  v_src text := pg_get_functiondef('public.dispatch_ingestion_domain_queue()'::regprocedure);
  v_new text;
  v_from_active text := $f$ IF v_active>=v_worker_limit
 THEN RETURN '{"skipped":"capacity"}';END IF;$f$;
  v_to_active text := $t$ -- A queued wake holds no lease yet; count open wake jobs as workers too.
 SELECT greatest(v_active,(SELECT count(*) FROM public.runtime_jobs
  WHERE dedupe_key LIKE 'ingestion\_wake:%' AND status IN('queued','running')))::integer INTO v_active;
 IF v_active>=v_worker_limit
 THEN RETURN '{"skipped":"capacity"}';END IF;$t$;
  v_from_wake text := $f$ FOR v_i IN 1..least(v_wake_limit,v_worker_limit-v_active,v_domains) LOOP
 SELECT net.http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/ingestion-domain-worker',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=90000) INTO v_request;
 v_requests:=v_requests||to_jsonb(v_request);
 END LOOP;
 RETURN jsonb_build_object('request_id',v_requests->0,'request_ids',v_requests,'requests_dispatched',jsonb_array_length(v_requests));$f$;
  v_to_wake text := $t$ -- One runtime job per wake slot; a slot whose job is still open is skipped.
 FOR v_i IN 1..v_worker_limit LOOP
 EXIT WHEN jsonb_array_length(v_requests)>=least(v_wake_limit,v_worker_limit-v_active,v_domains);
 INSERT INTO public.runtime_jobs(kind,dedupe_key,payload,max_attempts,lease_seconds,priority)
 VALUES('invoke_function','ingestion_wake:'||v_i,
  jsonb_build_object('function','ingestion-domain-worker','body','{}'::jsonb,'timeout_ms',120000),1,240,50)
 ON CONFLICT(dedupe_key) WHERE status IN('queued','running') AND dedupe_key IS NOT NULL DO NOTHING
 RETURNING id INTO v_request;
 IF v_request IS NOT NULL THEN v_requests:=v_requests||to_jsonb(v_request);END IF;
 END LOOP;
 RETURN jsonb_build_object('job_id',v_requests->0,'job_ids',v_requests,'wakes_enqueued',jsonb_array_length(v_requests));$t$;
BEGIN
  IF position('ingestion_wake:' IN v_src) > 0 THEN
    RAISE NOTICE 'dispatch_ingestion_domain_queue: already on the job runtime';
    RETURN;
  END IF;
  IF (length(v_src) - length(replace(v_src, v_from_active, ''))) / length(v_from_active) <> 1
     OR (length(v_src) - length(replace(v_src, v_from_wake, ''))) / length(v_from_wake) <> 1 THEN
    RAISE EXCEPTION 'dispatch_ingestion_domain_queue differs from 99991796026953; not patched';
  END IF;
  v_new := replace(replace(v_src, v_from_active, v_to_active), v_from_wake, v_to_wake);
  EXECUTE v_new;
END
$patch$;

DO $verify$
DECLARE
  v_src text := regexp_replace(pg_get_functiondef('public.dispatch_ingestion_domain_queue()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
BEGIN
  IF position('net.http_post' IN v_src) > 0 THEN
    RAISE EXCEPTION 'dispatch_ingestion_domain_queue still posts through pg_net';
  END IF;
  IF position('''ingestion_wake:''||v_i' IN v_src) = 0
     OR position('''ingestion-domain-worker''' IN v_src) = 0 THEN
    RAISE EXCEPTION 'dispatch_ingestion_domain_queue does not enqueue worker wakes';
  END IF;
  IF position('ingestion\_wake:%' IN v_src) = 0 THEN
    RAISE EXCEPTION 'dispatch_ingestion_domain_queue does not count open wakes as workers';
  END IF;
END
$verify$;
