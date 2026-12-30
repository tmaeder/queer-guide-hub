BEGIN;
DO $test$
BEGIN
 IF EXISTS(SELECT 1 FROM api_private.ingestion_domain_controls WHERE domain IN('news','marketplace') AND batch_size<>2) THEN
  RAISE EXCEPTION 'Trial batch sizes were not reverted';END IF;
 IF pg_get_functiondef('public.dispatch_ingestion_domain_queue()'::regprocedure) LIKE '%requests_dispatched%' THEN
  RAISE EXCEPTION 'Trial dispatcher remains enabled';END IF;
 IF pg_get_functiondef('public.claim_ingestion_domain_queue()'::regprocedure) NOT LIKE '%v_ids:=v_ids[1:2]%' THEN
  RAISE EXCEPTION 'Model safety clamp was lost';END IF;
END $test$;
ROLLBACK;
