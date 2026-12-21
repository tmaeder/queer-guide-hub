-- The job runtime wakeup must keep polling after a dependency outage. Its
-- errors still count and an operator can still disable it from the registry.
do $patch$
declare
  definition text := pg_get_functiondef('public.admin_automation_runs_after_finish()'::regprocedure);
  previous text := 'if v_now_failures is not null and v_now_failures >= v_threshold then';
  revised text := 'if v_now_failures is not null and v_now_failures >= v_threshold'
    || ' and new.automation_slug is distinct from ''job_runtime_tick'' then';
begin
  if position(revised in definition) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous, '')) <> length(previous) then
    raise exception 'Expected one automation auto-pause condition';
  end if;
  execute replace(definition, previous, revised);
end
$patch$;

select set_config('app.automation_state_source', 'incident_recovery', true);
select set_config('app.automation_state_reason', 'Restore the shared job runtime wakeup', true);

update public.admin_automations
set enabled = true, lifecycle_state = 'active', consecutive_failures = 0
where slug = 'job_runtime_tick' and lifecycle_state = 'auto_paused' and not enabled;

select cron.schedule(a.action->>'jobname', a.schedule,
  public.admin_automation_effective_command(a.slug, a.action->>'command'))
from public.admin_automations a
where a.slug = 'job_runtime_tick' and a.enabled and a.action->>'type' = 'cron'
  and not exists (select 1 from cron.job j where j.jobname = a.action->>'jobname');
