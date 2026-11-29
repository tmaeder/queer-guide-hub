-- Aborting fetch does not cancel the upstream Edge Function. Keep timed-out
-- stages exclusive beyond the hosted platform's 400s maximum worker duration.
CREATE OR REPLACE FUNCTION public.claim_city_ingestion_pilot()
RETURNS TABLE(lease_token uuid,generation bigint)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 WITH due AS (
  SELECT q.singleton FROM api_private.city_ingestion_queue q
  WHERE q.pending AND q.next_attempt_at<=now()
   AND (q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND EXISTS(SELECT 1 FROM public.admin_automations a WHERE a.slug='city_ingestion_pilot' AND a.enabled)
   AND (SELECT count(*)=5 FROM public.admin_automations WHERE enabled AND slug IN(
    'city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit'))
  FOR UPDATE SKIP LOCKED
 )
 UPDATE api_private.city_ingestion_queue q SET lease_token=gen_random_uuid(),
  lease_expires_at=now()+interval '10 minutes',updated_at=now()
 FROM due WHERE q.singleton=due.singleton RETURNING q.lease_token,q.generation;
$fn$;

CREATE OR REPLACE FUNCTION public.finish_city_ingestion_pilot(
 p_lease_token uuid,p_generation bigint,p_summary jsonb,p_error text DEFAULT NULL,p_more boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_pending boolean;
BEGIN
 UPDATE api_private.city_ingestion_queue q SET
  pending=p_error IS NOT NULL OR p_more OR q.generation>p_generation,
  attempts=CASE WHEN p_error IS NULL THEN 0 ELSE least(q.attempts+1,10) END,
  next_attempt_at=CASE WHEN p_error IS NULL THEN now()
   ELSE greatest(q.lease_expires_at,now()+make_interval(secs=>least(1800,30*power(2,least(q.attempts,6))::integer))) END,
  lease_token=NULL,lease_expires_at=CASE WHEN p_error IS NULL THEN NULL ELSE q.lease_expires_at END,dispatched_at=NULL,
  last_summary=coalesce(p_summary,'{}'),last_error=left(p_error,2000),updated_at=now()
 WHERE q.singleton AND q.lease_token=p_lease_token AND q.lease_expires_at>now()
 RETURNING q.pending INTO v_pending;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale city ingestion lease' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('pending',v_pending);
END $fn$;


CREATE OR REPLACE FUNCTION public.city_ingestion_backstop_allowed()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT NOT EXISTS(SELECT 1 FROM api_private.city_ingestion_queue WHERE lease_expires_at>now())
 AND NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='city_ingestion_pilot' AND enabled);
$fn$;
REVOKE ALL ON FUNCTION public.city_ingestion_backstop_allowed() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.city_ingestion_backstop_allowed() TO service_role;

-- Keep the hourly jobs and their original commands for immediate rollback, but
-- do not run a second ingestion path concurrently with the enabled pilot.
DO $wrap$
DECLARE a record;
BEGIN
 FOR a IN SELECT slug,action->>'command' command FROM public.admin_automations
  WHERE slug IN('city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit')
   AND action->>'command' IS NOT NULL AND NOT action ? 'city_pilot_original_command'
 LOOP
  UPDATE public.admin_automations SET action=action||jsonb_build_object(
   'city_pilot_original_command',a.command,
   'command',format($cmd$DO $city_backstop$ BEGIN
    IF public.city_ingestion_backstop_allowed() THEN EXECUTE %L; END IF;
   END $city_backstop$;$cmd$,a.command)),updated_at=now() WHERE slug=a.slug;
 END LOOP;
END $wrap$;
SELECT public.sync_automations_to_cron(true);
