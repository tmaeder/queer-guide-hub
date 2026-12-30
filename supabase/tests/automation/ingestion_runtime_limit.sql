BEGIN;
DO $test$
DECLARE v_result jsonb;
BEGIN
 UPDATE public.admin_automations SET enabled=true WHERE slug IN('news_ingestion_queue','marketplace_ingestion_queue');
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data)
 SELECT gen_random_uuid(),t,e,'pending','{}'::jsonb FROM(VALUES('news_articles','news'),('marketplace_listings','marketplace'))x(t,e);
 UPDATE public.admin_automations SET action=action||'{"max_wake_requests":1}'::jsonb WHERE slug='ingestion_queue_dispatch';
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF v_result->>'requests_dispatched'<>'1' THEN RAISE EXCEPTION 'baseline runtime limit ignored';END IF;
 UPDATE public.admin_automations SET action=action||'{"max_wake_requests":2}'::jsonb WHERE slug='ingestion_queue_dispatch';
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF v_result->>'requests_dispatched'<>'2' THEN RAISE EXCEPTION 'capacity runtime limit ignored';END IF;
 UPDATE public.admin_automations SET action=action||'{"max_wake_requests":3}'::jsonb WHERE slug='ingestion_queue_dispatch';
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF v_result->>'requests_dispatched'<>'1' THEN RAISE EXCEPTION 'invalid limit did not fall back safely';END IF;
END $test$;
ROLLBACK;
