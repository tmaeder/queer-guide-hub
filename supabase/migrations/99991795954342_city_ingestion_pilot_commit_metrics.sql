-- Native commit records per-row failures as rejected staging rows rather than
-- throwing. Preserve that behavior and report those failures to the pilot.
CREATE OR REPLACE FUNCTION public.commit_city_ingestion_pilot(p_lease_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_result jsonb; v_ids uuid[]; v_failed integer;
BEGIN
 PERFORM 1 FROM api_private.city_ingestion_queue WHERE singleton
  AND lease_token=p_lease_token AND lease_expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale city ingestion lease' USING ERRCODE='40001'; END IF;
 IF NOT public.city_ingestion_pilot_lease_valid(p_lease_token)
 THEN RAISE EXCEPTION 'city ingestion pilot paused'; END IF;
 SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO v_ids FROM (
  SELECT id FROM public.ingestion_staging
  WHERE target_table='cities' AND disposition IN('pending','approved')
   AND ai_validation_status='approved'
   AND (dedup_status IN('unique','duplicate','merge_candidate') OR dedup_status IS NULL)
   AND (review_status IN('auto','approved') OR review_status IS NULL)
  ORDER BY created_at ASC LIMIT 20 FOR UPDATE SKIP LOCKED
 ) eligible;
 SELECT jsonb_build_object('items_processed',count(*),'items_succeeded',count(*),
  'results',coalesce(jsonb_agg(to_jsonb(c)),'[]')) INTO v_result
 FROM public.commit_city_staging_batch(cardinality(v_ids)) c;
 SELECT count(*) INTO v_failed FROM public.ingestion_staging
 WHERE id=ANY(v_ids) AND disposition='rejected' AND error_message LIKE 'commit_fn:%';
 RETURN v_result||jsonb_build_object('items_processed',cardinality(v_ids),'items_failed',v_failed);
END $fn$;
REVOKE ALL ON FUNCTION public.commit_city_ingestion_pilot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_city_ingestion_pilot(uuid) TO service_role;
