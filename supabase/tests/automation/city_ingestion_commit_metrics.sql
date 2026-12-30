-- Scratch database only: replaces the native commit with a deterministic failing
-- writer inside the rollback to test the wrapper's actual observed row outcomes.
BEGIN;
CREATE OR REPLACE FUNCTION public.commit_city_staging_batch(p_limit integer)
RETURNS TABLE(staging_id uuid,city_id uuid,action text) LANGUAGE plpgsql AS $mock$
BEGIN
 UPDATE public.ingestion_staging SET disposition='rejected',error_message='commit_fn: test row error'
 WHERE id IN(SELECT id FROM public.ingestion_staging WHERE target_table='cities'
  AND disposition='pending' AND review_status='auto' AND ai_validation_status='approved' AND dedup_status='unique' LIMIT p_limit);
 RETURN;
END $mock$;
DO $test$
DECLARE v_lease record; v_result jsonb; v_review uuid:=gen_random_uuid();
BEGIN
 UPDATE public.admin_automations SET enabled=true WHERE slug='city_ingestion_pilot';
 UPDATE api_private.city_ingestion_queue SET pending=true,generation=generation+1,
  attempts=0,next_attempt_at=now(),lease_token=null,lease_expires_at=null;
 INSERT INTO public.ingestion_staging(id,target_table,source_type,raw_data,disposition,ai_validation_status,dedup_status,review_status)
 VALUES(gen_random_uuid(),'cities','api','{}','pending','approved','unique','auto'),
  (v_review,'cities','api','{}','pending','approved','unique','pending_review');
 SELECT * INTO v_lease FROM public.claim_city_ingestion_pilot();
 v_result:=public.commit_city_ingestion_pilot(v_lease.lease_token);
 IF v_result->>'items_failed'<>'1' OR v_result->>'items_succeeded'<>'0'
 THEN RAISE EXCEPTION 'native row failure hidden: %',v_result; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ingestion_staging WHERE id=v_review AND disposition='pending' AND review_status='pending_review')
 THEN RAISE EXCEPTION 'human review gate bypassed'; END IF;
END $test$;
ROLLBACK;
