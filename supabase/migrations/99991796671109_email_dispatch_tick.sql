-- One cron job for the five every-minute email dispatchers.
--
-- Before (24h on prod, 2026-12-07): five jobs at '* * * * *' -> 7,200 runs,
-- 4,667 DB s, 52 'job startup timeout' failures, 0 real errors. Each
-- run_email_*() only enqueues one net.http_post; called together in one session
-- they take ~0.3 s cold, so the cost was five pg_cron connections opening at
-- the same second every minute against max_parallel_workers = 2.
--
-- Design:
--  * New registry row email_dispatch_tick owns the only cron job. It is type
--    'rpc' but carries action.command, so sync_automations_to_cron() branch (d)
--    can recreate the job if the row is disabled and re-enabled.
--  * The five rows stay as per-dispatcher switches and are marked
--    action.dispatched_by = 'email_dispatch_tick'. They have no cron job any
--    more, so the reconciler has nothing to kill, fix or recreate for them.
--    Disabling one: the tick skips it (and run_email_*() still checks its own
--    row, as before).
--  * Each dispatcher runs in its own exception block, so one failure cannot
--    stop the others.
--  * Run tracking per dispatcher is kept in the shape the projector wrote
--    (admin_automation_project_cron_runs only sees cron jobs by jobname): an
--    'error' run on failure (feeds consecutive_failures -> auto-pause of that
--    dispatcher only), and a sampled 'success' run at most hourly, or at once
--    after a non-success state so the failure counter resets.

create or replace function public.run_email_dispatch_tick()
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $fn$
declare
  r record;
  v_err text;
  v_called text[] := '{}';
  v_skipped text[] := '{}';
  v_failed text[] := '{}';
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

    begin
      execute format('select public.%I()', r.fn);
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

    v_called := v_called || r.slug;
    if r.last_run_status is distinct from 'success'
       or r.last_success is null
       or r.last_success < now() - interval '1 hour' then
      insert into public.admin_automation_runs
        (automation_id, automation_slug, status, started_at, finished_at, summary)
      values
        (r.id, r.slug, 'success', now(), clock_timestamp(),
         jsonb_build_object('source', 'email_dispatch_tick', 'sampled', true));
    end if;
  end loop;

  return jsonb_build_object('called', v_called, 'skipped', v_skipped, 'failed', v_failed);
end
$fn$;

revoke all on function public.run_email_dispatch_tick() from public, anon, authenticated;

insert into public.admin_automations
  (name, slug, description, action, trigger, schedule, enabled, managed_by, conditions)
values (
  'Email dispatch tick',
  'email_dispatch_tick',
  'One cron job that runs every enabled email dispatcher (rows with action.dispatched_by = email_dispatch_tick), each isolated. Disabling this row stops all five; disable a single dispatcher on its own row.',
  jsonb_build_object(
    'type', 'rpc',
    'fn', 'run_email_dispatch_tick',
    'jobname', 'email_dispatch_tick',
    'command', 'select public.run_email_dispatch_tick()'
  ),
  '{"type":"schedule"}'::jsonb,
  '* * * * *',
  true,
  'system',
  '[]'::jsonb
)
on conflict (slug) do update
  set action = excluded.action,
      schedule = excluded.schedule,
      description = excluded.description;

update public.admin_automations
set action = action || '{"dispatched_by":"email_dispatch_tick"}'::jsonb
where slug in ('email_trip_invitations', 'email_journey_dispatch', 'email_outbox_dispatch',
               'email_group_mentions', 'email_operations')
  and action->>'dispatched_by' is distinct from 'email_dispatch_tick';

do $cron$
declare
  s text;
begin
  foreach s in array array['email_trip_invitations', 'email_journey_dispatch', 'email_outbox_dispatch',
                           'email_group_mentions', 'email_operations', 'email_dispatch_tick'] loop
    if exists (select 1 from cron.job where jobname = s) then
      perform cron.unschedule(s);
    end if;
  end loop;
  perform cron.schedule('email_dispatch_tick', '* * * * *', 'select public.run_email_dispatch_tick()');
end
$cron$;

do $verify$
declare
  v_bad int;
  v_tick record;
  v_sync jsonb;
begin
  -- P1: every email dispatcher row that exists is registered under the tick.
  -- A fresh database (CI) may carry none of the five rows; only an existing
  -- row left outside the tick fails, since its email would stop being sent.
  select count(*) into v_bad from public.admin_automations
   where slug in ('email_trip_invitations', 'email_journey_dispatch', 'email_outbox_dispatch',
                  'email_group_mentions', 'email_operations')
     and (action->>'dispatched_by' is distinct from 'email_dispatch_tick'
          or action->>'fn' is null);
  if v_bad <> 0 then
    raise exception 'P1 failed: % email dispatcher(s) not registered under email_dispatch_tick', v_bad;
  end if;

  -- P2: no cron job calls a dispatcher directly any more.
  select count(*) into v_bad from cron.job
   where jobname <> 'email_dispatch_tick'
     and command ~* 'run_email_(trip_invitations|journey_dispatch|outbox_dispatch|group_mentions|operations)';
  if v_bad <> 0 then
    raise exception 'P2 failed: % cron job(s) still call an email dispatcher directly', v_bad;
  end if;

  -- P3: exactly one active tick job, and it matches the registry.
  select j.schedule, j.command, j.active, a.enabled, a.schedule as reg_schedule, a.action->>'command' as reg_command
    into v_tick
    from cron.job j join public.admin_automations a on a.slug = j.jobname
   where j.jobname = 'email_dispatch_tick';
  if not found or not v_tick.active or not v_tick.enabled
     or v_tick.schedule <> v_tick.reg_schedule or v_tick.command <> v_tick.reg_command then
    raise exception 'P3 failed: email_dispatch_tick cron and registry disagree: %', to_jsonb(v_tick);
  end if;

  -- P4: the reconciler would change nothing for these six jobs. Scoped to the
  -- exact names: other jobs' drift (or a CI database's) is not this file's.
  v_sync := public.sync_automations_to_cron(false);
  if v_sync::text ~ '"(email_trip_invitations|email_journey_dispatch|email_outbox_dispatch|email_group_mentions|email_operations|email_dispatch_tick)"' then
    raise exception 'P4 failed: sync_automations_to_cron would act on an email job: %', v_sync;
  end if;
end
$verify$;
