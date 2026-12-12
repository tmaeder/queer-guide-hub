-- Give the event gap claim more time, and re-enable event_image_backfill.
--
-- event_image_backfill (every 5 minutes, batch 4) has auto-paused three times
-- (2026-11-18, 12-01, 12-07). After the last pause it recorded one more
-- success before the nightly sync unscheduled it, so it reads as
-- "auto-paused, then recovered, never re-enabled", which the pipeline health
-- check hard-fails on. Its failures are HTTP 500s from event-image-backfill,
-- and the function log for 2026-12-07 shows the cause:
-- "claim: canceling statement due to statement timeout".
--
-- The claim is claim_event_gaps(), which carries its own
-- statement_timeout = '20s' (20261117032448). Measured on prod 2026-12-12,
-- real claim path, image lane, batch 4, in a rolled-back transaction:
-- 20,375 ms and 13,228 ms back to back. Most of it is the enrollment scan
-- (9.4 s) and the queue scan (4.1 s). A 20 s limit therefore fails whenever
-- the database is busy, which is why the job pauses every week or two.
--
-- This raises the function's limit to 45 s. The worker allows 90 s of work
-- after the claim and the cron posts with a 120 s timeout, so a slow claim
-- can now at worst end as a pg_net timeout, which is recorded as partial and
-- does not count toward auto-pause. It does not make the claim cheaper; the
-- enrollment scan is the real cost and is left for its own change.
-- The content lane (event-agentic-enrich) shares this function and gets the
-- same headroom.
--
-- The job is re-enabled and its cron recreated from the registry command, as
-- for the staging drains in 99991797067439. Undo: alter the function back to
-- '20s' and set enabled = false.

alter function public.claim_event_gaps(text, uuid, integer, uuid[], boolean)
  set statement_timeout = '45s';

notify pgrst, 'reload schema';

do $reenable$
declare
  r     record;
  v_job bigint;
  v_cmd text;
begin
  perform set_config('app.automation_state_reason',
    'claim_event_gaps timeout raised to 45s (99991797068181); re-enabled after recurring claim timeouts', true);

  select a.slug, a.schedule,
         coalesce(a.action->>'jobname', a.slug) as jobname,
         a.action->>'command' as command
    into r
    from public.admin_automations a
   where a.slug = 'event_image_backfill';

  -- Soft precondition: a fresh or CI database may have no registry row.
  if r.slug is null then
    raise notice 'event_image_backfill has no registry row; nothing to re-enable';
    return;
  end if;

  update public.admin_automations
     set enabled = true, consecutive_failures = 0, consecutive_partials = 0
   where slug = r.slug;

  v_cmd := public.admin_automation_effective_command(r.slug, r.command);
  if v_cmd is null then
    raise exception 'event_image_backfill has no command to schedule';
  end if;

  select jobid into v_job from cron.job where jobname = r.jobname;
  if v_job is null then
    perform cron.schedule(r.jobname, r.schedule, v_cmd);
  else
    perform cron.alter_job(v_job, schedule => r.schedule, command => v_cmd, active => true);
  end if;
end
$reenable$;

do $verify$
begin
  if not exists (
    select 1 from pg_proc p
     where p.oid = 'public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure
       and 'statement_timeout=45s' = any(p.proconfig)
       and 'plan_cache_mode=force_custom_plan' = any(p.proconfig)
  ) then
    raise exception 'claim_event_gaps does not carry statement_timeout=45s and force_custom_plan';
  end if;

  if exists (select 1 from public.admin_automations where slug = 'event_image_backfill')
     and not exists (
       select 1
         from public.admin_automations a
         join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
        where a.slug = 'event_image_backfill'
          and a.enabled and a.lifecycle_state = 'active' and j.active
          and j.command like 'SELECT public.admin_automation_run_begin(%'
     ) then
    raise exception 'event_image_backfill is not re-enabled and scheduled';
  end if;
end
$verify$;
