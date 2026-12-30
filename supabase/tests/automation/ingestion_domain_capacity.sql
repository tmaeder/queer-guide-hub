BEGIN;
DO $test$
DECLARE v_id uuid;v_claim record;v_second record;v_third record;
BEGIN
 UPDATE public.admin_automations SET enabled=true WHERE slug IN('venue_ingestion_queue','news_ingestion_queue','event_ingestion_queue');
 UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL,batch_size=1,max_batches_per_hour=1
 WHERE domain IN('venue','news','event');
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data)
 SELECT gen_random_uuid(),t,e,'pending','{}'::jsonb FROM (VALUES('venues','venue'),('news_articles','news'),('events','event')) x(t,e);
 -- Exercise recovery rather than the insertion trigger.
 DELETE FROM api_private.ingestion_domain_queue;
 PERFORM public.reconcile_ingestion_domain_queue(3);
 IF (SELECT count(*) FROM api_private.ingestion_domain_queue)<>3 THEN RAISE EXCEPTION 'recovery domain starvation';END IF;
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 SELECT * INTO v_second FROM public.claim_ingestion_domain_queue();
 SELECT * INTO v_third FROM public.claim_ingestion_domain_queue();
 IF v_claim.lease_token IS NULL OR v_second.lease_token IS NULL OR v_claim.domain=v_second.domain
  OR v_third.lease_token IS NOT NULL THEN RAISE EXCEPTION 'global capacity or domain exclusion failed';END IF;
 UPDATE public.admin_automations SET enabled=false WHERE slug=(SELECT required_flags[1] FROM api_private.ingestion_domain_controls WHERE domain=v_claim.domain);
 IF public.ingestion_domain_lease_valid(v_claim.lease_token) THEN RAISE EXCEPTION 'child pause ignored';END IF;
 UPDATE public.admin_automations SET enabled=true WHERE slug=(SELECT required_flags[1] FROM api_private.ingestion_domain_controls WHERE domain=v_claim.domain);
 PERFORM public.finish_ingestion_domain_queue(v_claim.lease_token,0,false,null,false,'{}');
 -- Releasing a worker must not let that domain exceed its hourly claim cap.
 SELECT * INTO v_third FROM public.claim_ingestion_domain_queue();
 IF v_third.domain=v_claim.domain THEN RAISE EXCEPTION 'hourly budget ignored';END IF;
 -- Review holds must not fill recovery with repeated empty work.
 v_id:=gen_random_uuid();
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data,normalized_data,ai_validation_status,review_status)
 VALUES(v_id,'venues','venue','pending','{}','{}','needs_review','pending_review');
 DELETE FROM api_private.ingestion_domain_queue WHERE staging_id=v_id;
 PERFORM public.reconcile_ingestion_domain_queue(10);
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE staging_id=v_id) THEN RAISE EXCEPTION 'held row recovered';END IF;
END $test$;
ROLLBACK;
