-- The five-minute Review cleanup omitted the existing historical source-outcome
-- handlers because their previous entry point is a manual-only repair routine.
SET LOCAL lock_timeout='5s';
DO $patch$
DECLARE definition text;
anchor constant text := 'return api_private.enqueue_review_news_source_recovery(v_limit,p_dry_run)';
replacement constant text := $replacement$return
 (case when auth.uid() is null then jsonb_build_object(
   'historical_source_brevity',public.reconcile_historical_event_brevity(v_limit,p_dry_run),
   'historical_source_copy_absence',public.reconcile_historical_event_copy_absence(v_limit,p_dry_run))
  else jsonb_build_object('historical_source_outcomes',jsonb_build_object(
   'skipped',true,'reason','internal_source_outcomes_only')) end)
 || api_private.enqueue_review_news_source_recovery(v_limit,p_dry_run)$replacement$;
BEGIN
 definition:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 IF strpos(definition,'historical_source_copy_absence')>0 THEN
  RAISE EXCEPTION 'Scheduled historical source outcomes already installed';
 END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Review automatic-resolution contract changed';
 END IF;
 EXECUTE replace(definition,anchor,replacement);
END $patch$;
