-- Venue and event geocoding triggers on the job runtime.
--
--   trg_venue_geocode  AFTER INSERT OR UPDATE OF latitude, longitude, address ON venues
--   trg_event_geocode  AFTER INSERT OR UPDATE OF latitude, longitude, venue_id ON events
--
-- Both fire for a live row with no city_id and post one call per row to
-- backfill-venue-cities ({"venue_id"} / {"event_id"}, its single-record mode)
-- through pg_net, with pg_net's default 5s timeout. Nothing read the answers,
-- and a bulk import fires one simultaneous call per row at a function whose
-- geocoder allows about one request a second. Measured 2026-12-12: 7 calls in
-- the previous 6 hours, at most a few dozen rows a day.
--
-- The triggers now enqueue a runtime job per row through
-- job_enqueue_geocode(kind, id) instead: dedupe key 'geocode:<kind>:<id>' (a
-- row updated again while its job is still open is not queued twice),
-- priority 200 (after everything else), one attempt, 60s timeout. The
-- runtime's running cap spreads a burst out. The venue_geocode_reverse and
-- venue_geocode_forward sweeps (every 5 and 15 minutes) still cover any row
-- this fast path misses.
--
-- backfill-venue-cities accepts the internal secret job-runner sends (through
-- requireAdmin, since 99991797023709) and is already a runtime target.
-- The trigger functions stay SECURITY DEFINER: app users write venues and
-- events and have no access to runtime_jobs.
--
-- ROLLBACK: re-run the notify_venue_geocode / notify_event_geocode definitions
-- from 20260703170000_rotate_webhook_secret_to_vault.sql.

CREATE OR REPLACE FUNCTION public.job_enqueue_geocode(p_kind text, p_id uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id bigint;
BEGIN
  IF p_kind NOT IN ('venue', 'event') OR p_id IS NULL THEN
    RAISE EXCEPTION 'job_enqueue_geocode: bad kind % or id', p_kind USING errcode = '22023';
  END IF;
  INSERT INTO public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  VALUES (
    'invoke_function',
    'geocode:' || p_kind || ':' || p_id,
    jsonb_build_object(
      'function',   'backfill-venue-cities',
      'body',       jsonb_build_object(p_kind || '_id', p_id::text),
      'timeout_ms', 60000
    ),
    1, 180, 200
  )
  ON CONFLICT (dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

REVOKE ALL ON FUNCTION public.job_enqueue_geocode(text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_venue_geocode()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.city_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.latitude IS NULL AND NEW.longitude IS NULL AND (NEW.address IS NULL OR NEW.address = '') THEN
    RETURN NEW;
  END IF;

  PERFORM public.job_enqueue_geocode('venue', NEW.id);

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_event_geocode()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.city_id IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.latitude IS NULL AND NEW.longitude IS NULL AND NEW.venue_id IS NULL THEN RETURN NEW; END IF;

  PERFORM public.job_enqueue_geocode('event', NEW.id);
  RETURN NEW;
END;
$function$;

DO $verify$
BEGIN
  IF position('net.http_post' IN regexp_replace(pg_get_functiondef('public.notify_venue_geocode()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0
     OR position('net.http_post' IN regexp_replace(pg_get_functiondef('public.notify_event_geocode()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 THEN
    RAISE EXCEPTION 'a geocode trigger function still posts through pg_net';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_venue_geocode' AND tgrelid = 'public.venues'::regclass AND tgenabled <> 'D')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_event_geocode' AND tgrelid = 'public.events'::regclass AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'a geocode trigger is missing or disabled';
  END IF;
END
$verify$;
