-- The five every-minute email dispatchers on the job runtime.
--
-- email_dispatch_tick (every minute) calls run_email_dispatch_tick(), which
-- runs each enabled registry row marked action.dispatched_by =
-- 'email_dispatch_tick' (99991796671109):
--
--   email_group_mentions    run_email_group_mentions    send-group-notifications
--   email_journey_dispatch  run_email_journey_dispatch  email-journeys
--   email_operations        run_email_operations        email-operations
--   email_outbox_dispatch   run_email_outbox_dispatch   email-dispatch
--   email_trip_invitations  run_email_trip_invitations  trip-invitations
--
-- Each run_email_*() posts once through pg_net. The tick records an 'error'
-- run only when that SQL call raises, which it practically never does, and a
-- sampled 'success' run at most hourly. Nothing read the HTTP answers, so a
-- dispatcher answering 500 every minute would read healthy. (Measured
-- 2026-12-12 over 24 hours: about 1,430 calls each, all 200/202 but one 503
-- each.)
--
-- The tick now enqueues one runtime job per enabled dispatcher instead
-- (dedupe key 'email_tick:<slug>', priority 20, one attempt, 60s timeout).
-- Tracking stays in the same sampled shape, because five rows a minute for
-- each automation would add about 7,200 run rows a day:
--
--   * a failed job writes an 'error' run for its dispatcher (trigger
--     trg_runtime_jobs_email_tick_failed), which drives consecutive_failures
--     and auto-pause as before. A timed-out or expired job is 'partial' at the
--     runtime and writes nothing, the same absence-of-evidence rule.
--   * the tick writes a sampled 'success' run only when that dispatcher's
--     newest finished job succeeded within the last 10 minutes. A stalled
--     runner therefore stops the successes instead of faking them.
--
-- The tick also deletes its own succeeded jobs after a day (failed and partial
-- jobs keep the runtime's 30 days), so the runtime table does not grow by
-- 7,200 rows a day.
--
-- A registry row that the tick dispatches but that has no entry in the map
-- below still runs through its run_email_*() function, as before. The
-- run_email_*() functions are unchanged and remain the manual path.
--
-- All five targets accept the internal secret job-runner sends
-- (requireInternalOrAdmin).
--
-- ROLLBACK: drop trigger trg_runtime_jobs_email_tick_failed on runtime_jobs,
-- then re-run run_email_dispatch_tick from
-- 99991796671109_email_dispatch_tick.sql (it matched the live body).

CREATE OR REPLACE FUNCTION public.run_email_dispatch_tick()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  v_err text;
  v_fn text;
  v_body jsonb;
  v_job bigint;
  v_called text[] := '{}';
  v_queued text[] := '{}';
  v_skipped text[] := '{}';
  v_failed text[] := '{}';
  v_pruned int;
begin
  for r in
    select a.id, a.slug, a.enabled, a.last_run_status, a.action->>'fn' as fn,
           (select max(x.started_at) from public.admin_automation_runs x
             where x.automation_id = a.id and x.status = 'success') as last_success
    from public.admin_automations a
    where a.action->>'dispatched_by' = 'email_dispatch_tick'
    order by a.slug
  loop
    if not r.enabled then
      v_skipped := v_skipped || r.slug;
      continue;
    end if;

    select m.fn, m.body::jsonb into v_fn, v_body
      from (values
        ('email_group_mentions',   'send-group-notifications', '{"action":"tick"}'),
        ('email_journey_dispatch', 'email-journeys',           '{"action":"tick"}'),
        ('email_operations',       'email-operations',         '{"action":"tick"}'),
        ('email_outbox_dispatch',  'email-dispatch',           '{}'),
        ('email_trip_invitations', 'trip-invitations',         '{"action":"tick"}')
      ) as m(slug, fn, body)
     where m.slug = r.slug;

    begin
      if v_fn is null then
        execute format('select public.%I()', r.fn);
        v_called := v_called || r.slug;
      else
        insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
        values (
          'invoke_function',
          'email_tick:' || r.slug,
          jsonb_build_object('function', v_fn, 'body', v_body, 'timeout_ms', 60000),
          1, 180, 20
        )
        on conflict (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null
        do nothing
        returning id into v_job;
        v_queued := v_queued || r.slug;
      end if;
    exception when others then
      get stacked diagnostics v_err = message_text;
      insert into public.admin_automation_runs
        (automation_id, automation_slug, status, started_at, finished_at, error, summary)
      values
        (r.id, r.slug, 'error', now(), clock_timestamp(),
         left(coalesce(v_err, 'dispatcher failed'), 4000),
         jsonb_build_object('source', 'email_dispatch_tick'));
      v_failed := v_failed || r.slug;
      continue;
    end;

    -- Sampled success: from the job outcome for runtime dispatchers, from the
    -- SQL call (as before) for the others.
    if (r.last_run_status is distinct from 'success'
        or r.last_success is null
        or r.last_success < now() - interval '1 hour')
       and (v_fn is null or exists (
         select 1 from (
           select j.status, j.finished_at from public.runtime_jobs j
            where j.dedupe_key = 'email_tick:' || r.slug
              and j.status in ('succeeded', 'failed', 'partial')
            order by j.finished_at desc nulls last
            limit 1
         ) last_job
         where last_job.status = 'succeeded'
           and last_job.finished_at > now() - interval '10 minutes'))
    then
      insert into public.admin_automation_runs
        (automation_id, automation_slug, status, started_at, finished_at, summary)
      values
        (r.id, r.slug, 'success', now(), clock_timestamp(),
         jsonb_build_object('source', 'email_dispatch_tick', 'sampled', true));
    end if;
  end loop;

  delete from public.runtime_jobs
   where dedupe_key like 'email\_tick:%'
     and status = 'succeeded'
     and finished_at < now() - interval '1 day';
  get diagnostics v_pruned = row_count;

  return jsonb_build_object('called', v_called, 'queued', v_queued, 'skipped', v_skipped,
                            'failed', v_failed, 'pruned', v_pruned);
end
$function$;

CREATE OR REPLACE FUNCTION public.runtime_jobs_email_tick_failed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_slug text := substr(new.dedupe_key, length('email_tick:') + 1);
begin
  insert into public.admin_automation_runs
    (automation_id, automation_slug, status, started_at, finished_at, error, summary)
  select a.id, a.slug, 'error', coalesce(new.started_at, now()), coalesce(new.finished_at, now()),
         left(coalesce(new.last_error, 'job failed'), 4000),
         jsonb_build_object('source', 'email_dispatch_tick', 'job_id', new.id,
                            'http_status', new.result->'http_status')
    from public.admin_automations a
   where a.slug = v_slug;
  return null;
end
$function$;

DROP TRIGGER IF EXISTS trg_runtime_jobs_email_tick_failed ON public.runtime_jobs;
CREATE TRIGGER trg_runtime_jobs_email_tick_failed
  AFTER UPDATE OF status ON public.runtime_jobs
  FOR EACH ROW
  WHEN (new.status = 'failed' AND old.status IS DISTINCT FROM 'failed'
        AND new.dedupe_key LIKE 'email\_tick:%')
  EXECUTE FUNCTION public.runtime_jobs_email_tick_failed();

REVOKE ALL ON FUNCTION public.run_email_dispatch_tick() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.runtime_jobs_email_tick_failed() FROM PUBLIC, anon, authenticated;

DO $verify$
DECLARE
  v_missing text;
BEGIN
  -- Every dispatcher the tick runs is in the map, so none falls back to pg_net.
  SELECT string_agg(a.slug, ', ') INTO v_missing
    FROM public.admin_automations a
   WHERE a.action->>'dispatched_by' = 'email_dispatch_tick'
     AND a.slug NOT IN ('email_group_mentions', 'email_journey_dispatch', 'email_operations',
                        'email_outbox_dispatch', 'email_trip_invitations');
  IF v_missing IS NOT NULL THEN
    RAISE WARNING 'email dispatchers not on the job runtime (still posted through pg_net): %', v_missing;
  END IF;
  IF position('net.http_post' IN regexp_replace(pg_get_functiondef('public.run_email_dispatch_tick()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 THEN
    RAISE EXCEPTION 'run_email_dispatch_tick posts through pg_net itself';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgname = 'trg_runtime_jobs_email_tick_failed'
                    AND tgrelid = 'public.runtime_jobs'::regclass AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'trg_runtime_jobs_email_tick_failed is missing or disabled';
  END IF;
END
$verify$;
