-- Three consecutive 60s cancellations auto-paused this job on 2026-12-06.
-- Current measured aggregate runtime is 61s (release 33s, tags 21s, others 7s).
-- Give the scheduled transaction 120s, outside PostgREST's unchanged 8s limit.
-- Store the command in the registry: an rpc-only action cannot be recreated
-- by sync_automations_to_cron when the missing cron is reconciled.
insert into public.admin_automations
  (slug, name, description, managed_by, trigger, action, schedule, enabled,
   lifecycle_state, consecutive_failures, consecutive_partials, last_run_status)
values (
  'gate_snapshots_refresh', 'PR gate snapshots refresh',
  'Refresh four gate snapshots every ten minutes with a bounded 120s transaction; CI freshness limit remains thirty minutes.',
  'system', '{"type":"schedule"}'::jsonb,
  jsonb_build_object('type', 'cron', 'jobname', 'gate_snapshots_refresh',
    'command', 'SET statement_timeout = ''120s''; SELECT public.refresh_gate_snapshots();'),
  '3-59/10 * * * *', true, 'active', 0, 0, null
)
on conflict (slug) do update
set action = excluded.action, schedule = excluded.schedule,
    description = excluded.description, enabled = true, lifecycle_state = 'active',
    consecutive_failures = 0, consecutive_partials = 0, last_run_status = null;

do $repair$
declare
  refresh_command text;
begin
  select public.admin_automation_effective_command(slug, action->>'command')
    into refresh_command from public.admin_automations where slug = 'gate_snapshots_refresh';
  perform cron.schedule('gate_snapshots_refresh', '3-59/10 * * * *', refresh_command);

  if not exists (
    select 1 from cron.job j join public.admin_automations a on a.slug = j.jobname
     where j.jobname = 'gate_snapshots_refresh' and j.active and a.enabled
       and a.lifecycle_state = 'active' and a.consecutive_failures = 0
       and a.action->>'type' = 'cron' and j.schedule = a.schedule
       and j.command = refresh_command
  ) then
    raise exception 'Gate snapshot refresh registry and cron must be active and agree';
  end if;
end
$repair$;
