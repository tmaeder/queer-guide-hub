BEGIN;
DO $test$
DECLARE v_claim record;v_ids uuid[];v_i integer;
BEGIN
 UPDATE public.admin_automations SET enabled=false WHERE slug IN('news_ingestion_queue','venue_ingestion_queue','event_ingestion_queue','personality_ingestion_queue');
 UPDATE api_private.ingestion_domain_controls SET batch_size=5,max_batches_per_hour=30 WHERE domain='marketplace';
 FOR v_i IN 1..5 LOOP
  INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data,normalized_data,
   ai_validation_status,review_status,dedup_status,classification_result)
  VALUES(gen_random_uuid(),'marketplace_listings','marketplace','pending','{}','{}',
   'approved','approved','unique','{"lgbti_relevant":true}');
 END LOOP;
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF cardinality(v_claim.staging_ids)<>5 THEN RAISE EXCEPTION 'classified bulk cohort not widened';END IF;
 v_ids:=v_claim.staging_ids;
 UPDATE public.ingestion_staging SET disposition='committed' WHERE id=ANY(v_ids);
 PERFORM public.finish_ingestion_domain_queue(v_claim.lease_token,0,false,null,false,'{}');
 UPDATE public.ingestion_staging SET disposition='pending',classification_result=NULL WHERE id=ANY(v_ids);
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 IF cardinality(v_claim.staging_ids)<>2 THEN RAISE EXCEPTION 'unmeasured model cohort widened';END IF;
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE domain='marketplace' AND lease_token IS NOT NULL AND NOT staging_id=ANY(v_claim.staging_ids)) THEN RAISE EXCEPTION 'unclaimed records locked';END IF;
END $test$;
ROLLBACK;
