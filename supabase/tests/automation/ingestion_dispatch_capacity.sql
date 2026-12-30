BEGIN;
CREATE TABLE net.dispatch_test_calls(id bigserial PRIMARY KEY);
CREATE OR REPLACE FUNCTION net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE v_id bigint;BEGIN INSERT INTO net.dispatch_test_calls DEFAULT VALUES RETURNING id INTO v_id;RETURN v_id;END $$;
DO $test$
DECLARE v_result jsonb;v_claim record;v_second record;
BEGIN
 INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data)
 SELECT gen_random_uuid(),t,e,'pending','{}'::jsonb FROM(VALUES('news_articles','news'),('marketplace_listings','marketplace'))x(t,e);
 TRUNCATE net.dispatch_test_calls;
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF (v_result->>'requests_dispatched')::integer<>2 OR (SELECT count(*) FROM net.dispatch_test_calls)<>2 THEN RAISE EXCEPTION 'two free slots not filled';END IF;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF v_result->>'skipped'<>'coalesced' OR (SELECT count(*) FROM net.dispatch_test_calls)<>2 THEN RAISE EXCEPTION 'wakeups not coalesced';END IF;
 SELECT * INTO v_claim FROM public.claim_ingestion_domain_queue();
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF (v_result->>'requests_dispatched')::integer<>1 THEN RAISE EXCEPTION 'occupied slot counted as free';END IF;
 SELECT * INTO v_second FROM public.claim_ingestion_domain_queue();
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=NULL;
 v_result:=public.dispatch_ingestion_domain_queue();
 IF v_result->>'skipped'<>'capacity' THEN RAISE EXCEPTION 'global cap bypassed';END IF;
END $test$;
ROLLBACK;
