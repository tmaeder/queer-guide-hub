-- Run after the pilot migration. All state and fixture changes roll back.
BEGIN;
DO $test$
DECLARE v_id uuid:=gen_random_uuid(); v_lease record; v_second record; v_generation bigint; v_finished jsonb;
BEGIN
 UPDATE public.admin_automations SET enabled=false WHERE slug='city_ingestion_pilot';
 UPDATE api_private.city_ingestion_queue SET pending=false,generation=0,attempts=0,
  lease_token=null,lease_expires_at=null,next_attempt_at=now(),dispatched_at=null;
 -- One statement with two rows must enqueue just one generation.
 INSERT INTO public.ingestion_staging(id,target_table,source_type,raw_data,disposition)
 VALUES(v_id,'cities','api','{"name":"queue-test"}','pending'),
  (gen_random_uuid(),'cities','api','{"name":"queue-test-2"}','pending');
 IF (SELECT generation FROM api_private.city_ingestion_queue)<>1 THEN RAISE EXCEPTION 'not coalesced'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_id AND entity_type='city' AND ai_validation_status='pending' AND review_status='auto') THEN RAISE EXCEPTION 'type normalization changed a gate'; END IF;
 SELECT * INTO v_lease FROM public.claim_city_ingestion_pilot();
 IF v_lease.lease_token IS NOT NULL THEN RAISE EXCEPTION 'paused pilot claimed work'; END IF;
 IF NOT public.city_ingestion_backstop_allowed() THEN RAISE EXCEPTION 'paused pilot blocked backstop'; END IF;
 UPDATE public.admin_automations SET enabled=true WHERE slug='city_ingestion_pilot';
 IF public.city_ingestion_backstop_allowed() THEN RAISE EXCEPTION 'enabled pilot overlaps backstop'; END IF;
 SELECT * INTO v_lease FROM public.claim_city_ingestion_pilot();
 IF v_lease.lease_token IS NULL THEN RAISE EXCEPTION 'claim missing'; END IF;
 SELECT * INTO v_second FROM public.claim_city_ingestion_pilot();
 IF v_second.lease_token IS NOT NULL THEN RAISE EXCEPTION 'overlapping claim'; END IF;
 -- Heartbeat-only updates must not cause a busy loop.
 UPDATE public.ingestion_staging SET updated_at=clock_timestamp() WHERE id=v_id;
 IF (SELECT generation FROM api_private.city_ingestion_queue)<>1 THEN RAISE EXCEPTION 'heartbeat enqueued'; END IF;
 -- Work arriving while leased must survive acknowledgement of the old generation.
 UPDATE public.ingestion_staging SET raw_data='{"name":"changed"}' WHERE id=v_id;
 v_finished:=public.finish_city_ingestion_pilot(v_lease.lease_token,v_lease.generation,'{}');
 IF NOT (v_finished->>'pending')::boolean THEN RAISE EXCEPTION 'lost concurrent work'; END IF;
 BEGIN
  PERFORM public.finish_city_ingestion_pilot(v_lease.lease_token,v_lease.generation,'{}');
  RAISE EXCEPTION 'stale lease accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 SELECT * INTO v_lease FROM public.claim_city_ingestion_pilot();
 PERFORM public.finish_city_ingestion_pilot(v_lease.lease_token,v_lease.generation,'{}','transient');
 IF NOT EXISTS(SELECT 1 FROM api_private.city_ingestion_queue WHERE pending AND attempts=1 AND next_attempt_at>now())
 THEN RAISE EXCEPTION 'retry backoff missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM api_private.city_ingestion_queue WHERE next_attempt_at>=lease_expires_at AND lease_expires_at>now()+interval '9 minutes') THEN RAISE EXCEPTION 'timeout cooldown shorter than upstream lifetime'; END IF;
 SELECT * INTO v_second FROM public.claim_city_ingestion_pilot();
 IF v_second.lease_token IS NOT NULL THEN RAISE EXCEPTION 'orphaned upstream work overlapped'; END IF;
 UPDATE api_private.city_ingestion_queue SET next_attempt_at=now(),lease_expires_at=null;
 SELECT * INTO v_lease FROM public.claim_city_ingestion_pilot();
 UPDATE api_private.city_ingestion_queue SET lease_expires_at=now()-interval '1 second';
 IF public.city_ingestion_pilot_lease_valid(v_lease.lease_token) THEN RAISE EXCEPTION 'expired lease valid'; END IF;
 SELECT * INTO v_second FROM public.claim_city_ingestion_pilot();
 IF v_second.lease_token IS NULL OR v_second.lease_token=v_lease.lease_token THEN RAISE EXCEPTION 'crashed worker not recovered'; END IF;
 BEGIN
  PERFORM public.commit_city_ingestion_pilot(v_lease.lease_token);
  RAISE EXCEPTION 'stale worker committed';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 UPDATE public.admin_automations SET enabled=false WHERE slug='city_drain_review';
 IF public.city_ingestion_pilot_lease_valid(v_second.lease_token) THEN RAISE EXCEPTION 'stage pause ignored'; END IF;
 IF has_function_privilege('anon','public.claim_city_ingestion_pilot()','execute')
 OR has_function_privilege('authenticated','public.commit_city_ingestion_pilot(uuid)','execute')
 THEN RAISE EXCEPTION 'queue RPC exposed to public'; END IF;
END $test$;
ROLLBACK;
