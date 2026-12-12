-- Re-enable the seven staging drains that auto-paused on work-list timeouts.
--
-- mp_drain_validate, vn_drain_validate, mp_drain_dedup, vn_drain_dedup,
-- mp_drain_review, vn_drain_review and city_drain_review each failed three
-- runs in a row between 2026-12-08 and 12-11 with HTTP 500
-- "load: canceling statement due to statement timeout", auto-paused, and were
-- then unscheduled by the nightly sync. Their pipeline stages have not run
-- since. The cause, the stage's own work-list SELECT, is indexed by the three
-- migrations before this one (99991797076843 / 36 / 37).
--
-- Registry first: enabled = true and consecutive_failures = 0. Then the cron
-- job is recreated from the registry command through
-- admin_automation_effective_command(), the same wrapping the reconciler
-- applies, so the run is tracked. This file does not call
-- sync_automations_to_cron(): that reconciler is global and would also act on
-- every other drifted job in the same pass.
--
-- If a drain fails three more times for a different reason it auto-pauses
-- again, which is the intended signal; the pipeline health check lists it.
--
-- Undo: set enabled = false on the rows and cron.unschedule the jobs.

do $reenable$
declare
  r     record;
  v_job bigint;
  v_cmd text;
begin
  perform set_config('app.automation_state_reason',
    'work-list indexes added (99991797076843-37); re-enabled after load timeouts', true);

  for r in
    select a.slug, a.schedule,
           coalesce(a.action->>'jobname', a.slug) as jobname,
           a.action->>'command' as command
      from public.admin_automations a
     where a.slug in ('mp_drain_validate', 'vn_drain_validate',
                      'mp_drain_dedup', 'vn_drain_dedup',
                      'mp_drain_review', 'vn_drain_review', 'city_drain_review')
  loop
    update public.admin_automations
       set enabled = true, consecutive_failures = 0, consecutive_partials = 0
     where slug = r.slug;

    v_cmd := public.admin_automation_effective_command(r.slug, r.command);
    if v_cmd is null then
      raise exception '% has no command to schedule', r.slug;
    end if;

    select jobid into v_job from cron.job where jobname = r.jobname;
    if v_job is null then
      perform cron.schedule(r.jobname, r.schedule, v_cmd);
    else
      perform cron.alter_job(v_job, schedule => r.schedule, command => v_cmd, active => true);
    end if;
  end loop;
end
$reenable$;

do $verify$
declare
  v_bad text;
begin
  select string_agg(a.slug, ', ') into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('mp_drain_validate', 'vn_drain_validate',
                    'mp_drain_dedup', 'vn_drain_dedup',
                    'mp_drain_review', 'vn_drain_review', 'city_drain_review')
     and (not a.enabled or j.jobid is null or not j.active
          or j.command not like 'SELECT public.admin_automation_run_begin(%');
  if v_bad is not null then
    raise exception 'staging drains not re-enabled and scheduled: %', v_bad;
  end if;
end
$verify$;
