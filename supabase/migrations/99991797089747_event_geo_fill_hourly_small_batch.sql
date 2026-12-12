-- Re-enable event_geo_fill with a batch that fits, hourly instead of nightly.
--
-- event_geo_fill copies a city's coordinates and timezone onto events that lack
-- them. Its registry row has been enabled = false (lifecycle_state 'paused') and
-- its cron job absent since 2026-10-29 05:05 UTC. No migration disabled it, and
-- its run history has been pruned, so the cause is inferred, not recorded: it
-- auto-paused on timeouts. Measured on prod 2026-12-12 in rolled-back
-- transactions:
--   run_event_geo_fill(500)  did not finish in 60 s (cancelled)
--   run_event_geo_fill(50)   13.1 s  (50 coordinates set)
--   selection alone          5.8 s   (seq scan of events)
-- So a row costs about 0.15 s, almost all of it in the events triggers that fire
-- on the UPDATE (zzzz_location_consistency, trg_content_revision,
-- trg_events_taxonomy, invalidate_changed_event_location_review). A 500-row
-- batch needs well over a minute on a busy database.
--
-- Effect of the pause, read off event_geo_derivation_signals() the same day:
-- 7,839 events never visited, and 406 visited before the pause whose city now
-- has coordinates they could take (the pipeline-health "stuck without
-- coordinates" check, baseline 50).
--
-- The fix keeps the function unchanged and runs it at 100 rows every hour
-- (about 25-30 s at the measured rate, 2,400 rows a day), so the backlog of
-- roughly 8,250 clears in about four days and new events are filled the same
-- day instead of the next night. Minute 37, off the hour.
--
-- The cron is recreated from the registry command through
-- admin_automation_effective_command(), as in 99991797076850 and
-- 99991797076852. For this pure-SQL command that is the command itself (no
-- run_begin wrapper): its runs are recorded by the cron projector.
-- Undo: set enabled = false (the nightly sync then unschedules it).

do $reenable$
declare
  r     record;
  v_job bigint;
  v_cmd text;
begin
  perform set_config('app.automation_state_reason',
    'event_geo_fill re-enabled at batch 100 hourly (99991797089747); batch 500 exceeded its time budget', true);

  select a.slug,
         coalesce(a.action->>'jobname', a.slug) as jobname
    into r
    from public.admin_automations a
   where a.slug = 'event_geo_fill';

  -- Soft precondition: a fresh or CI database may have no registry row.
  if r.slug is null then
    raise notice 'event_geo_fill has no registry row; nothing to re-enable';
    return;
  end if;

  update public.admin_automations
     set enabled = true,
         consecutive_failures = 0,
         consecutive_partials = 0,
         schedule = '37 * * * *',
         action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_event_geo_fill(100)'::text))
   where slug = r.slug;

  v_cmd := public.admin_automation_effective_command(r.slug, 'SELECT public.run_event_geo_fill(100)');
  if v_cmd is null then
    raise exception 'event_geo_fill has no command to schedule';
  end if;

  select jobid into v_job from cron.job where jobname = r.jobname;
  if v_job is null then
    perform cron.schedule(r.jobname, '37 * * * *', v_cmd);
  else
    perform cron.alter_job(v_job, schedule => '37 * * * *', command => v_cmd, active => true);
  end if;
end
$reenable$;

do $verify$
begin
  if exists (select 1 from public.admin_automations where slug = 'event_geo_fill')
     and not exists (
       select 1
         from public.admin_automations a
         join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
        where a.slug = 'event_geo_fill'
          and a.enabled and a.lifecycle_state = 'active' and j.active
          and a.schedule = '37 * * * *' and j.schedule = '37 * * * *'
          and a.action->>'command' = 'SELECT public.run_event_geo_fill(100)'
          and j.command = public.admin_automation_effective_command(a.slug, a.action->>'command')
     ) then
    raise exception 'event_geo_fill is not re-enabled hourly at batch 100';
  end if;
end
$verify$;
