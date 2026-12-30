BEGIN;
DO $test$
DECLARE v_a uuid:=gen_random_uuid();v_b uuid:=gen_random_uuid();v_live uuid:=gen_random_uuid();v_claim record;v_claim2 record;v_result jsonb;
BEGIN
 -- The canary whitelist is a second gate even if the parent is accidentally on.
 UPDATE public.admin_automations SET enabled=true WHERE slug='venue_ingestion_queue';
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data)
 VALUES(v_a,'venues','venue','pending','{"name":"A"}'),(v_b,'venues','venue','pending','{"name":"B"}');
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF v_claim.lease_token IS NOT NULL THEN RAISE EXCEPTION 'canary whitelist bypassed';END IF;
 UPDATE api_private.ingestion_domain_controls SET validation_ids=ARRAY[v_a],batch_size=2 WHERE domain='venue';
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF v_claim.staging_ids IS DISTINCT FROM ARRAY[v_a] THEN RAISE EXCEPTION 'cohort widened: %',v_claim.staging_ids;END IF;
 SELECT * INTO v_claim2 FROM public.claim_ingestion_domain_queue();
 IF v_claim2.lease_token IS NOT NULL THEN RAISE EXCEPTION 'domain overlap';END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='vn_drain_commit') THEN RAISE EXCEPTION 'old primary cron remains';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='vn_drain_commit' AND enabled AND schedule IS NULL AND action->>'type'='queue_stage') THEN RAISE EXCEPTION 'stage control lost';END IF;
 -- New input during processing must survive its older generation's finish.
 UPDATE public.ingestion_staging SET raw_data='{"name":"changed"}' WHERE id=v_a;
 v_result:=public.finish_ingestion_domain_queue(v_claim.lease_token,2,true,null,false,'{}');
 IF NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE staging_id=v_a AND stage_cursor=2 AND generation>processed_generation) THEN RAISE EXCEPTION 'checkpoint or generation lost';END IF;
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF v_claim.stage_cursor<>2 THEN RAISE EXCEPTION 'checkpoint not resumed';END IF;
 v_result:=public.finish_ingestion_domain_queue(v_claim.lease_token,2,true,'timeout',false,'{}');
 SELECT * INTO v_claim2 FROM public.claim_ingestion_domain_queue();
 IF v_claim2.lease_token IS NOT NULL THEN RAISE EXCEPTION 'upstream timeout exclusion lost';END IF;
 UPDATE public.admin_automations SET enabled=false WHERE slug='venue_ingestion_queue';
 IF public.ingestion_domain_backstop_allowed('venue') THEN RAISE EXCEPTION 'fallback overlapped orphaned upstream';END IF;
 UPDATE api_private.ingestion_domain_queue SET lease_expires_at=null,next_attempt_at=now();
 IF NOT public.ingestion_domain_backstop_allowed('venue') THEN RAISE EXCEPTION 'fallback unavailable';END IF;
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='vn_drain_commit') THEN RAISE EXCEPTION 'fallback schedule not restored';END IF;
 -- A live DAG retains ownership; recovery only claims it once terminal.
 INSERT INTO public.pipeline_runs VALUES(v_live,'running',null);
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data,pipeline_run_id)
 VALUES(gen_random_uuid(),'events','event','pending','{}',v_live);
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q JOIN public.ingestion_staging s ON s.id=q.staging_id WHERE s.pipeline_run_id=v_live) THEN RAISE EXCEPTION 'live DAG stolen';END IF;
 IF has_function_privilege('anon','public.claim_ingestion_domain_queue()','execute') OR has_function_privilege('authenticated','public.run_ingestion_domain_sql_stage(uuid,text)','execute') THEN RAISE EXCEPTION 'queue RPC public';END IF;
END $test$;
ROLLBACK;
