-- City staging is the bounded pilot. Existing hourly drains remain the backstop.
-- This transactional outbox coalesces a batch into one wakeup, not one HTTP call per row.
CREATE TABLE IF NOT EXISTS api_private.city_ingestion_queue (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 generation bigint NOT NULL DEFAULT 0,
 pending boolean NOT NULL DEFAULT false,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 lease_token uuid,
 lease_expires_at timestamptz,
 dispatched_at timestamptz,
 enqueued_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 last_summary jsonb NOT NULL DEFAULT '{}',
 last_error text
);
ALTER TABLE api_private.city_ingestion_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON api_private.city_ingestion_queue FROM PUBLIC,anon,authenticated;
GRANT SELECT ON api_private.city_ingestion_queue TO service_role;
INSERT INTO api_private.city_ingestion_queue(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.dispatch_city_ingestion_pilot()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_due boolean; v_request bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='city_ingestion_pilot' AND enabled)
 THEN RETURN '{"skipped":"paused"}'; END IF;
 IF (SELECT count(*) FROM public.admin_automations WHERE enabled AND slug IN(
  'city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit'))<>5
 THEN RETURN '{"skipped":"stage_paused"}'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('city_ingestion_pilot_dispatch'))
 THEN RETURN '{"skipped":"dispatch_in_progress"}'; END IF;
 UPDATE api_private.city_ingestion_queue SET dispatched_at=now()
 WHERE singleton AND pending AND next_attempt_at<=now()
  AND (lease_expires_at IS NULL OR lease_expires_at<=now())
  AND (dispatched_at IS NULL OR dispatched_at<now()-interval '30 seconds')
 RETURNING true INTO v_due;
 IF NOT coalesce(v_due,false) THEN RETURN '{"skipped":"no_due_work"}'; END IF;
 SELECT net.http_post(
  url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/city-ingestion-pilot',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=90000) INTO v_request;
 RETURN jsonb_build_object('request_id',v_request);
END $fn$;

CREATE OR REPLACE FUNCTION api_private.enqueue_city_ingestion_pilot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_changed boolean;
BEGIN
 -- Transition tables bound the check to this statement's rows, not the staging corpus.
 IF TG_OP='INSERT' THEN
  SELECT EXISTS(SELECT 1 FROM city_new_rows n WHERE n.target_table='cities'
   AND n.disposition IN('pending','approved')) INTO v_changed;
 ELSE
  SELECT EXISTS(SELECT 1 FROM city_new_rows n JOIN city_old_rows o USING(id)
   WHERE n.target_table='cities' AND n.disposition IN('pending','approved')
   AND (to_jsonb(n)-'updated_at') IS DISTINCT FROM (to_jsonb(o)-'updated_at')) INTO v_changed;
 END IF;
 IF NOT v_changed THEN RETURN NULL; END IF;
 UPDATE api_private.city_ingestion_queue SET generation=generation+1,pending=true,
  enqueued_at=CASE WHEN pending THEN enqueued_at ELSE now() END,
  next_attempt_at=CASE WHEN attempts=0 THEN least(next_attempt_at,now()) ELSE next_attempt_at END,
  updated_at=now() WHERE singleton;
 -- A wakeup failure must not roll back staged source data or its durable outbox.
 BEGIN PERFORM public.dispatch_city_ingestion_pilot();
 EXCEPTION WHEN OTHERS THEN RAISE LOG 'City ingestion wakeup deferred: %',SQLSTATE;
 END;
 RETURN NULL;
END $fn$;

-- Canonical target-table identity fills missing discriminators only. Explicit
-- mismatches still reach validation; no validation/review decisions are changed.
CREATE OR REPLACE FUNCTION api_private.city_ingestion_staging_type()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN
 IF NEW.target_table='cities' AND NEW.entity_type IS NULL THEN NEW.entity_type:='city'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION api_private.city_ingestion_staging_type() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS city_ingestion_staging_type ON public.ingestion_staging;
CREATE TRIGGER city_ingestion_staging_type BEFORE INSERT OR UPDATE ON public.ingestion_staging
 FOR EACH ROW WHEN(NEW.target_table='cities' AND NEW.entity_type IS NULL)
 EXECUTE FUNCTION api_private.city_ingestion_staging_type();

DROP TRIGGER IF EXISTS city_ingestion_pilot_insert ON public.ingestion_staging;
CREATE TRIGGER city_ingestion_pilot_insert AFTER INSERT ON public.ingestion_staging
 REFERENCING NEW TABLE AS city_new_rows FOR EACH STATEMENT
 EXECUTE FUNCTION api_private.enqueue_city_ingestion_pilot();
DROP TRIGGER IF EXISTS city_ingestion_pilot_update ON public.ingestion_staging;
CREATE TRIGGER city_ingestion_pilot_update AFTER UPDATE ON public.ingestion_staging
 REFERENCING OLD TABLE AS city_old_rows NEW TABLE AS city_new_rows FOR EACH STATEMENT
 EXECUTE FUNCTION api_private.enqueue_city_ingestion_pilot();

CREATE OR REPLACE FUNCTION public.claim_city_ingestion_pilot()
RETURNS TABLE(lease_token uuid,generation bigint)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 WITH due AS (
  SELECT q.singleton FROM api_private.city_ingestion_queue q
  WHERE q.pending AND q.next_attempt_at<=now()
   AND (q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND EXISTS(SELECT 1 FROM public.admin_automations a WHERE a.slug='city_ingestion_pilot' AND a.enabled)
   AND (SELECT count(*)=5 FROM public.admin_automations WHERE enabled AND slug IN(
    'city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit'))
  FOR UPDATE SKIP LOCKED
 )
 UPDATE api_private.city_ingestion_queue q SET lease_token=gen_random_uuid(),
  lease_expires_at=now()+interval '120 seconds',updated_at=now()
 FROM due WHERE q.singleton=due.singleton RETURNING q.lease_token,q.generation;
$fn$;

CREATE OR REPLACE FUNCTION public.finish_city_ingestion_pilot(
 p_lease_token uuid,p_generation bigint,p_summary jsonb,p_error text DEFAULT NULL,p_more boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_pending boolean;
BEGIN
 UPDATE api_private.city_ingestion_queue q SET
  pending=p_error IS NOT NULL OR p_more OR q.generation>p_generation,
  attempts=CASE WHEN p_error IS NULL THEN 0 ELSE least(q.attempts+1,10) END,
  next_attempt_at=CASE WHEN p_error IS NULL THEN now()
   ELSE now()+make_interval(secs=>least(1800,30*power(2,least(q.attempts,6))::integer)) END,
  lease_token=NULL,lease_expires_at=NULL,dispatched_at=NULL,
  last_summary=coalesce(p_summary,'{}'),last_error=left(p_error,2000),updated_at=now()
 WHERE q.singleton AND q.lease_token=p_lease_token AND q.lease_expires_at>now()
 RETURNING q.pending INTO v_pending;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale city ingestion lease' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('pending',v_pending);
END $fn$;

CREATE OR REPLACE FUNCTION public.city_ingestion_pilot_lease_valid(p_lease_token uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM api_private.city_ingestion_queue q WHERE q.singleton
  AND q.lease_token=p_lease_token AND q.lease_expires_at>now())
 AND EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='city_ingestion_pilot' AND enabled)
 AND (SELECT count(*)=5 FROM public.admin_automations WHERE enabled AND slug IN(
  'city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit'));
$fn$;
REVOKE ALL ON FUNCTION public.city_ingestion_pilot_lease_valid(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.city_ingestion_pilot_lease_valid(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.commit_city_ingestion_pilot(p_lease_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_result jsonb;
BEGIN
 -- Hold the lease row while committing so a replacement worker cannot overlap.
 PERFORM 1 FROM api_private.city_ingestion_queue WHERE singleton
  AND lease_token=p_lease_token AND lease_expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale city ingestion lease' USING ERRCODE='40001'; END IF;
 IF NOT public.city_ingestion_pilot_lease_valid(p_lease_token)
 THEN RAISE EXCEPTION 'city ingestion pilot paused'; END IF;
 -- The canonical commit retains validation, dedup, review and identity gates.
 SELECT jsonb_build_object('items_processed',count(*),'items_succeeded',count(*),
  'items_failed',0,'results',coalesce(jsonb_agg(to_jsonb(c)),'[]')) INTO v_result
 FROM public.commit_city_staging_batch(20) c;
 RETURN v_result;
END $fn$;

REVOKE ALL ON FUNCTION public.dispatch_city_ingestion_pilot() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION api_private.enqueue_city_ingestion_pilot() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_city_ingestion_pilot() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_city_ingestion_pilot(uuid,bigint,jsonb,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.commit_city_ingestion_pilot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_city_ingestion_pilot(),public.claim_city_ingestion_pilot(),
 public.finish_city_ingestion_pilot(uuid,bigint,jsonb,text,boolean),public.commit_city_ingestion_pilot(uuid) TO service_role;

-- Start paused until the endpoint is deployed and the lease/gate tests pass.
INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
VALUES('city_ingestion_pilot','City ingestion queue pilot',
 'Transactional city staging outbox; leased ordered stages with retry backoff. Existing hourly drains remain the backstop.',
 'system',false,'{"type":"schedule"}','[]',
 jsonb_build_object('type','cron','jobname','city_ingestion_pilot','command','select public.dispatch_city_ingestion_pilot();'),
 '* * * * *','paused') ON CONFLICT(slug) DO NOTHING;
