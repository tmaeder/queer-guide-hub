-- News source auto-pause: retry every pause reason, not only 5xx/429.
--
-- run_news_source_unpause_sweep() (20260815100000) retried only pauses whose
-- reason matched HTTP 5xx/429 or a connection error, on the premise that a 404
-- means the feed is gone and an empty streak means it serves nothing. Measured
-- 2026-12-13 from the Supabase egress (pg_net, both the bot and browser UA):
-- three of six paused feeds serve again — Focus LGBT+ (paused on 403, now 200,
-- 30 items), Fugues (paused on 8 empty fetches, now 11 items) and The Gay
-- Passport (paused on 404, now 200, 10 items). Nothing would ever have retried
-- them. Non-transient reasons now get the same 3-attempt budget, but wait 7
-- days instead of 24 hours before each attempt, so a truly dead feed costs
-- three probes a week apart and then stays paused.
--
-- The other three are dead upstream and are deactivated (reversible):
--   L-MAG             — site relaunched on Next.js, no RSS/Atom endpoint left
--   Rambling Lesbians — anchor.fm feed 404, last episode 2024-07-07 (iTunes)
--   QX Magazine       — 403 to both bot and browser UA from Supabase egress

CREATE OR REPLACE FUNCTION public.run_news_source_unpause_sweep(p_max_attempts integer DEFAULT 3)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_unpaused integer := 0;
  v_reset    integer := 0;
BEGIN
  -- (1) Give back the attempt budget to sources that have since delivered.
  UPDATE public.news_sources
     SET auto_unpause_attempts = 0
   WHERE auto_unpause_attempts > 0
     AND NOT auto_paused
     AND last_successful_fetch > now() - interval '7 days';
  GET DIAGNOSTICS v_reset = ROW_COUNT;

  -- (2) Retry paused sources. Transient host faults (5xx, 429, connection
  -- errors) after 24h; anything else (403, 404, empty fetches) after 7 days.
  WITH candidates AS (
    SELECT id
      FROM public.news_sources
     WHERE auto_paused
       AND is_active
       AND auto_unpause_attempts < p_max_attempts
       AND coalesce(last_fetched_at, created_at) < now() - CASE
             WHEN auto_paused_reason ~ 'consecutive failures: (HTTP (5[0-9]{2}|429)|error sending request)'
             THEN interval '24 hours'
             ELSE interval '7 days'
           END
  )
  UPDATE public.news_sources s
     SET auto_paused           = false,
         auto_paused_reason    = NULL,
         consecutive_failures  = 0,
         backoff_until         = NULL,
         status                = 'active',
         auto_unpause_attempts = s.auto_unpause_attempts + 1,
         last_error            = format(
           'auto-unpaused for retry %s/%s; previous pause: %s',
           s.auto_unpause_attempts + 1, p_max_attempts, s.auto_paused_reason)
    FROM candidates c
   WHERE c.id = s.id;
  GET DIAGNOSTICS v_unpaused = ROW_COUNT;

  RETURN jsonb_build_object(
    'unpaused', v_unpaused,
    'attempt_budget_reset', v_reset,
    'max_attempts', p_max_attempts,
    'ran_at', now()
  );
END $function$;

REVOKE ALL ON FUNCTION public.run_news_source_unpause_sweep(integer) FROM PUBLIC, anon, authenticated;

-- Feeds verified serving again: un-pause now rather than waiting a week.
UPDATE public.news_sources
   SET auto_paused          = false,
       auto_paused_reason   = NULL,
       consecutive_failures = 0,
       backoff_until        = NULL,
       status               = 'active',
       last_error           = 'un-paused 2026-12-13: feed verified serving from Supabase egress'
 WHERE auto_paused
   AND url IN ('https://focusmidsouth.com/feed/',
               'https://www.fugues.com/feed/',
               'https://thegaypassport.com/feed/');

-- Feeds dead upstream: deactivate with the reason on the row.
UPDATE public.news_sources
   SET is_active  = false,
       last_error = 'deactivated 2026-12-13: ' || CASE url
         WHEN 'http://www.l-mag.de/rss.xml'               THEN 'site relaunched without an RSS feed'
         WHEN 'https://anchor.fm/s/ed573120/podcast/rss' THEN 'podcast feed 404, last episode 2024-07-07'
         WHEN 'https://www.qxmagazine.com/feed/'          THEN 'feed answers 403 to bot and browser user agents'
       END
 WHERE is_active
   AND url IN ('http://www.l-mag.de/rss.xml',
               'https://anchor.fm/s/ed573120/podcast/rss',
               'https://www.qxmagazine.com/feed/');

DO $verify$
DECLARE v_bad int;
BEGIN
  SELECT count(*) INTO v_bad FROM public.news_sources
   WHERE is_active AND auto_paused
     AND url IN ('https://focusmidsouth.com/feed/', 'https://www.fugues.com/feed/',
                 'https://thegaypassport.com/feed/', 'http://www.l-mag.de/rss.xml',
                 'https://anchor.fm/s/ed573120/podcast/rss', 'https://www.qxmagazine.com/feed/');
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'news source triage: % of the six named feeds still active and paused', v_bad;
  END IF;

  IF position('ELSE interval ''7 days''' IN regexp_replace(pg_get_functiondef('public.run_news_source_unpause_sweep(integer)'::regprocedure),
                                                  '--[^' || chr(10) || ']*', '', 'g')) = 0 THEN
    RAISE EXCEPTION 'run_news_source_unpause_sweep does not retry non-transient pauses';
  END IF;
END $verify$;
