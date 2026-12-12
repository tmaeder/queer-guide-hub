-- The entity-location worker wake on the job runtime.
--
--   wake_location_worker           AFTER INSERT ON entity_location_jobs (per statement)
--   wake_reopened_location_worker  AFTER UPDATE OF fingerprint, status (row back to pending)
--
-- Both run wake_entity_location_worker(), which takes the worker lease's
-- dispatch slot (lease free, nothing dispatched in the last 60 seconds) and
-- then posted to complete-entity-location through pg_net with the
-- WEBHOOK_SECRET header.
--
-- The scheduled path, entity_location_completion (every 5 minutes), has run
-- on the job runtime since 99991797023709. The wake still went around it:
-- disabling the registry row did not stop it, and a wake and a scheduled run
-- could call the worker at the same moment.
--
-- The wake now enqueues the same automation, job_enqueue_automation(
-- 'entity_location_completion'), so a wake is an ordinary run of that
-- automation: one run row, the 'automation:entity_location_completion' dedupe
-- key shared with the cron (a wake never starts a second worker), and the
-- registry row as the kill switch. When a job for it is already open the wake
-- does nothing, rather than letting job_enqueue_automation record a skipped
-- run on every wake. The lease gating is unchanged.
--
-- The wake enqueues only while the registry row carries action.job:
-- job_enqueue_automation raises otherwise, and the wake runs inside a
-- trigger, so after job_runtime_revert_automation (or on a database with no
-- registry rows) it must skip instead of failing the entity_location_jobs
-- write. The scheduled cron still runs in that case.
--
-- complete-entity-location already accepts the internal secret job-runner
-- sends (it is a runtime target). The function stays SECURITY DEFINER:
-- whatever writes entity_location_jobs has no access to runtime_jobs.
--
-- ROLLBACK: re-run wake_entity_location_worker from
-- 99991791810000_entity_location_completion.sql, then the string patch in
-- 20261117212117_nonblocking_location_worker_wake.sql (together they give
-- the live body this replaces).

CREATE OR REPLACE FUNCTION public.wake_entity_location_worker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 with ready as (
   select id from public.entity_location_worker_lease
   where id and until_at<=now() and dispatched_at<now()-interval '60 seconds'
   for update skip locked
 )
 update public.entity_location_worker_lease l set dispatched_at=now()
 from ready r where l.id=r.id;
 -- job_enqueue_automation raises for a slug with no row or no action.job;
 -- this runs inside a trigger, so check first rather than fail the write.
 if found and exists (
   select 1 from public.admin_automations
   where slug = 'entity_location_completion' and jsonb_typeof(action -> 'job') = 'object'
 ) and not exists (
   select 1 from public.runtime_jobs
   where dedupe_key = 'automation:entity_location_completion'
     and status in ('queued', 'running')
 ) then
   perform public.job_enqueue_automation('entity_location_completion');
 end if;
 return null;
end $function$;

DO $verify$
BEGIN
  IF position('net.http_post' IN regexp_replace(pg_get_functiondef('public.wake_entity_location_worker()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 THEN
    RAISE EXCEPTION 'wake_entity_location_worker still posts through pg_net';
  END IF;
  IF (SELECT count(*) FROM pg_trigger
       WHERE tgrelid = 'public.entity_location_jobs'::regclass
         AND tgname IN ('wake_location_worker', 'wake_reopened_location_worker')
         AND tgenabled <> 'D') <> 2 THEN
    RAISE EXCEPTION 'a location worker wake trigger is missing or disabled';
  END IF;
  -- A database built from migrations alone has no registry rows; production
  -- does. Only a row that exists and is not on the runtime is an error.
  IF NOT EXISTS (SELECT 1 FROM public.admin_automations WHERE slug = 'entity_location_completion') THEN
    RAISE NOTICE 'entity_location_completion: no registry row';
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.admin_automations
     WHERE slug = 'entity_location_completion'
       AND action -> 'job' ->> 'function' = 'complete-entity-location'
  ) THEN
    RAISE EXCEPTION 'entity_location_completion is not on the job runtime';
  END IF;
END
$verify$;
