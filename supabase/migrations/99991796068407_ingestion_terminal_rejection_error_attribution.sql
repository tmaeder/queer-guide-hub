-- 99991796068407_ingestion_terminal_rejection_error_attribution
--
-- A failed peer can share a lease with an expected relevance rejection.
-- The existing terminal branch acknowledges that rejection; retain the peer's
-- failure in the run/receipt summary without marking the rejected row failed.
DO $terminal_rejection$
DECLARE
  v_definition text;
  v_before text := $before$last_error=CASE WHEN p_error IS NOT NULL THEN left(p_error,2000)$before$;
  v_after text := $after$last_error=CASE WHEN p_error IS NOT NULL AND q.domain='marketplace'
   AND s.disposition='rejected' AND s.error_message='relevance_negative'
   AND s.classification_result @> '{"lgbti_relevant":false}'::jsonb THEN null
   WHEN p_error IS NOT NULL THEN left(p_error,2000)$after$;
BEGIN
  SELECT pg_get_functiondef('public.finish_ingestion_domain_queue(uuid,integer,boolean,text,boolean,jsonb)'::regprocedure)
    INTO v_definition;
  IF strpos(v_definition,v_after)>0 THEN RETURN; END IF;
  IF strpos(v_definition,v_before)=0 THEN
    RAISE EXCEPTION 'Queue finalizer error-attribution anchor changed';
  END IF;
  EXECUTE replace(v_definition,v_before,v_after);
END $terminal_rejection$;

