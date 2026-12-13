-- Translation jobs at priority 100 instead of 150.
--
-- Measured on prod, 2026-12-13. job-runner claims at most 6 jobs per
-- invocation and job_runtime_tick wakes it every 30 seconds, so the runtime
-- starts at most ~700 jobs an hour, and every invocation since 2026-12-12 was
-- full (6 of 6). At 20:25 that day the email ticks (99991797107108) began
-- enqueueing 5 priority-20 jobs a minute, ~290 an hour. Priority 100 fell
-- from ~355 to ~235 jobs an hour and kept a queue of ~30, and priority 150
-- (translate-i18n-batch, one job per i18n target) went from ~95 an hour to 0:
-- jobs queued at 21:04 started at 15:11 the next day. 99991797169394 (claim
-- aging) brought them back, but behind a ~7-minute priority-100 queue a
-- priority-150 job still waits ~58 minutes.
--
-- The runner capacity is the cause and is fixed in job-runner (CLAIM_LIMIT
-- 6 -> 12, same change). This migration covers the part that is specific to
-- translation: run_i18n_translation_dispatch keeps at most 5 translation jobs
-- open and enqueues nothing while 5 are queued or running, so translation
-- throughput is 5 divided by the time one job waits. Every minute of claim
-- wait cuts it directly, unlike an automation whose firing is one job. At
-- priority 100 a translation job waits no longer than the default automation
-- work. The every-minute scanners and the DAG stepper (priority 10) and the
-- email ticks (20) are still claimed first, which was the reason for 150.
--
-- Priority-200 jobs are the venue/event geocode jobs (job_enqueue_geocode,
-- backfill-venue-cities, one per row). They are single calls with no gate and
-- stay at 200; claim aging reaches them.
--
-- Patched in place from pg_get_functiondef with an exactly-once anchor, so the
-- rest of the dispatcher (reaper, slot gate, target order) is untouched.

do $patch$
declare
  v_def text;
  v_code text;
  v_from text := '1, 270, 150';
  v_to text := '1, 270, 100';
  v_count int;
begin
  if to_regprocedure('public.run_i18n_translation_dispatch(integer)') is null then
    raise notice 'i18n_dispatch_priority_100: dispatcher absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef('public.run_i18n_translation_dispatch(integer)'::regprocedure);
  v_code := regexp_replace(v_def, '--[^' || chr(10) || ']*', '', 'g');

  -- Already patched (re-run): nothing to do.
  if strpos(v_code, v_to) > 0 and strpos(v_code, v_from) = 0 then
    raise notice 'i18n_dispatch_priority_100: already patched';
    return;
  end if;

  v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
  if v_count <> 1 then
    raise exception 'i18n_dispatch_priority_100: priority anchor found % times', v_count;
  end if;

  execute replace(v_def, v_from, v_to);
end
$patch$;

-- Jobs already waiting move up too.
update public.runtime_jobs
   set priority = 100
 where dedupe_key like 'i18n\_target:%'
   and status = 'queued'
   and priority > 100;

do $verify$
declare
  v_code text;
begin
  if to_regprocedure('public.run_i18n_translation_dispatch(integer)') is null then
    return;
  end if;
  v_code := regexp_replace(
    pg_get_functiondef('public.run_i18n_translation_dispatch(integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  if strpos(v_code, '1, 270, 100') = 0
     or strpos(v_code, '1, 270, 150') > 0
     -- the rest of the dispatcher must survive
     or strpos(v_code, 'run_i18n_translation_reap') = 0
     or strpos(v_code, 'v_free := greatest(coalesce(p_slots, 5), 0) - v_open') = 0
     or strpos(v_code, '''i18n_target:'' || v_target.id') = 0 then
    raise exception 'i18n_dispatch_priority_100: patched dispatcher not present in the live definition';
  end if;
  if exists (
    select 1 from public.runtime_jobs
     where dedupe_key like 'i18n\_target:%' and status = 'queued' and priority > 100
  ) then
    raise exception 'i18n_dispatch_priority_100: queued translation jobs still above priority 100';
  end if;
end
$verify$;
