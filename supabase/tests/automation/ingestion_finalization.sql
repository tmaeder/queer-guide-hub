BEGIN;
CREATE FUNCTION pg_temp.fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF current_setting('test.fail_receipt',true)='on' THEN RAISE EXCEPTION 'injected receipt insert failure';END IF;RETURN NEW;END $$;
CREATE TRIGGER test_receipt_failure BEFORE INSERT ON api_private.ingestion_finalization_receipts FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_receipt();
DO $test$
DECLARE v_id uuid:=gen_random_uuid();v_other uuid:=gen_random_uuid();v_claim record;v_next record;v_result jsonb;v_old uuid;
BEGIN
 UPDATE public.admin_automations SET enabled=true WHERE slug='news_ingestion_queue';
 UPDATE public.admin_automations SET enabled=false WHERE slug IN('marketplace_ingestion_queue','venue_ingestion_queue','event_ingestion_queue','personality_ingestion_queue');
 UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL,max_batches_per_hour=30 WHERE domain='news';
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data) VALUES(v_id,'news_articles','news','pending','{}');
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();v_old:=v_claim.lease_token;
 UPDATE public.ingestion_staging SET disposition='rejected' WHERE id=v_id;
 v_result:=public.finish_ingestion_domain_queue(v_old,0,false,null,false,'{"review":{"rejected":1}}');
 IF v_result->>'replayed'<>'false' OR v_result->>'finished'<>'1' THEN RAISE EXCEPTION 'initial finish failed';END IF;
 v_result:=public.finish_ingestion_domain_queue(v_old,0,false,null,false,'{"review":{"rejected":1}}');
 IF v_result->>'replayed'<>'true' OR (SELECT count(*) FROM api_private.ingestion_finalization_receipts)<>1 THEN RAISE EXCEPTION 'receipt not replayed';END IF;
 BEGIN
  PERFORM public.finish_ingestion_domain_queue(v_old,1,true,null,false,'{}');
  RAISE EXCEPTION 'mismatched payload accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 -- An old receipt cannot acknowledge new work or clear its new lease.
 UPDATE public.ingestion_staging SET disposition='pending',raw_data='{"new":true}' WHERE id=v_id;
 SELECT * INTO v_next FROM public.claim_ingestion_domain_queue();
 v_result:=public.finish_ingestion_domain_queue(v_old,0,false,null,false,'{"review":{"rejected":1}}');
 IF NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE staging_id=v_id AND lease_token=v_next.lease_token AND generation>processed_generation) THEN RAISE EXCEPTION 'new lease was overwritten';END IF;
 UPDATE public.ingestion_staging SET disposition='rejected' WHERE id=v_id;
 PERFORM public.finish_ingestion_domain_queue(v_next.lease_token,0,false,null,false,'{}');
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data) VALUES(v_other,'news_articles','news','pending','{}');
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 UPDATE public.ingestion_staging SET disposition='rejected' WHERE id=v_other;
 PERFORM set_config('test.fail_receipt','on',true);
 BEGIN
  PERFORM public.finish_ingestion_domain_queue(v_claim.lease_token,0,false,null,false,'{}');
  RAISE EXCEPTION 'receipt failure not injected';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected receipt insert failure' THEN RAISE;END IF;END;
 IF NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue WHERE staging_id=v_other AND lease_token=v_claim.lease_token AND generation>processed_generation)
  OR EXISTS(SELECT 1 FROM api_private.ingestion_finalization_receipts WHERE lease_token=v_claim.lease_token) THEN RAISE EXCEPTION 'queue and receipt are not atomic';END IF;
 PERFORM set_config('test.fail_receipt','off',true);
 PERFORM public.finish_ingestion_domain_queue(v_claim.lease_token,0,false,null,false,'{}');
 BEGIN
  PERFORM public.finish_ingestion_domain_queue(gen_random_uuid(),0,false,null,false,'{}');
  RAISE EXCEPTION 'unknown lease accepted';
 EXCEPTION WHEN serialization_failure THEN NULL;END;
 IF has_table_privilege('anon','api_private.ingestion_finalization_receipts','select') OR has_table_privilege('authenticated','api_private.ingestion_finalization_receipts','insert') THEN RAISE EXCEPTION 'receipts exposed';END IF;
 INSERT INTO api_private.ingestion_finalization_receipts VALUES(gen_random_uuid(),'news','{}','\x01','{}',now()-interval '8 days');
 PERFORM public.reconcile_ingestion_domain_queue(1);
 IF EXISTS(SELECT 1 FROM api_private.ingestion_finalization_receipts WHERE finished_at<now()-interval '7 days') THEN RAISE EXCEPTION 'expired receipts not pruned';END IF;
END $test$;
ROLLBACK;
