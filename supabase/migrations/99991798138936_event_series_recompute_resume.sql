-- Resume event_series_recompute, which auto-paused on 2026-12-19.
--
-- Three hourly runs (2026-12-18 23:40, 12-19 00:40, 01:40) hit statement
-- timeouts while the instance was CPU-starved. auto_pause_threshold=3 set
-- enabled=false and the nightly reconciler then unscheduled the job. Since then
-- nothing has moved a series' representative row (series_next) forward: when
-- it passes, every upcoming member is still series_next=false, so the browse
-- feed (search_events) shows the series nowhere. Measured 2026-12-24: the
-- 512-date "Legendary Bingo West Hollywood" series had 0 upcoming rows with
-- series_next=true, and 7,394 rows were waiting for a change.
--
-- The function is unchanged. Its read side takes ~0.5 s. Each written row costs
-- ~8 ms (500 rows in 4.5 s, measured in a rolled-back transaction), so the
-- old batch of 4000 needed ~36 s and timed out under load. 1000 rows every
-- 15 minutes takes ~9 s per run and clears the backlog in about two hours;
-- steady state is a handful of rows per run.

update public.admin_automations
   set enabled = true,
       consecutive_failures = 0,
       schedule = '*/15 * * * *',
       action = jsonb_set(action, '{command}',
                          to_jsonb('SELECT public.run_event_series_recompute(1000);'::text))
 where slug = 'event_series_recompute';

select cron.unschedule(jobid)
  from cron.job
 where jobname = 'event_series_recompute';

select cron.schedule(
  'event_series_recompute',
  '*/15 * * * *',
  'SELECT public.run_event_series_recompute(1000);'
);

do $verify$
declare
  v_enabled boolean;
  v_cmd text;
begin
  -- A database rebuilt from zero (the PR "Critical paths" replay) has no
  -- registry row, so the UPDATE above matched nothing; there is nothing to
  -- verify there. Only a database that carries the row must end in this state.
  if not exists (select 1 from public.admin_automations where slug = 'event_series_recompute') then
    return;
  end if;
  select enabled, action->>'command' into v_enabled, v_cmd
    from public.admin_automations where slug = 'event_series_recompute';
  if v_enabled is distinct from true then
    raise exception 'event_series_recompute is not enabled in the registry';
  end if;
  if v_cmd is distinct from 'SELECT public.run_event_series_recompute(1000);' then
    raise exception 'event_series_recompute registry command is %', v_cmd;
  end if;
  if not exists (
    select 1 from cron.job
     where jobname = 'event_series_recompute'
       and active
       and schedule = '*/15 * * * *'
       and command = 'SELECT public.run_event_series_recompute(1000);'
  ) then
    raise exception 'event_series_recompute cron job is missing or differs from the registry';
  end if;
end
$verify$;
