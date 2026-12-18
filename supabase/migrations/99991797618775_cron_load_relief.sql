-- Cron load relief: throttle idle high-frequency jobs, stretch the nightly window,
-- and restore the jobs that auto-paused on statement timeouts.
--
-- WHY (measured 2026-12-18). Five of six daily ingestion pipelines (venues, events,
-- hotels, marketplace, personalities) had failed every night since 12-14 with
-- `canceling statement due to statement timeout`, inside pipeline-commit,
-- source-foursquare and dedup-city. Thirteen quality jobs auto-paused on the same
-- error, including plain INSERTs into content_revisions and admin_automation_runs:
-- an INSERT only times out when the whole instance is saturated, so the jobs were
-- victims, not causes.
--
-- Two load sources, both measured from cron.job_run_details over 24h:
--   1. ALL-DAY high-frequency jobs. The 30 most expensive crons cost ~3,000
--      CPU-minutes a day (two cores, continuously). entity_tag_reconcile alone runs
--      every minute at 18 s = 435 min/day. dedup_event_batch and dedup_venue_batch
--      each examined ~286k rows a day and changed ZERO. event_trust_recompute,
--      documented as nightly, ran hourly and rewrote ~36k events/day, each write
--      fanning out through content_revisions and the search reindex queue.
--   2. THE NIGHTLY CRUSH. 189 of ~200 fixed-hour jobs ran 02:00-05:59 UTC, 134 of
--      them in the 03 and 04 hours, with hours 07-23 nearly empty. The pipeline
--      failures cluster exactly there.
--
-- WHAT THIS DOES
--   A. Throttles a named list of jobs (reasons inline). Every change is reversible
--      from cron_schedule_change_log.
--   B. Stretches every remaining fixed-time job in [02:00, 06:30) monotonically onto
--      [02:00, 15:30): t' = 02:00 + (t - 02:00) * 3. Monotonic is the point: chains
--      like event_city_link (03:05) -> event_geo_fill (03:10) -> event_timezone_fill
--      (03:15), or village_relink -> completeness -> trust, keep their order; they
--      are only spaced three times further apart. User-facing sends (08:00
--      reminders, 09:03 doc-expiry push, 16:00 DM digest) lie outside the window and
--      do not move. Hour LISTS and ranges ("0 6,7 * * 3") are left alone.
--   C. Restores the auto-paused jobs whose only failure was the saturation timeout,
--      and writes their command into admin_automations.action.command. These are
--      `rpc` rows with NO stored command, which is why sync_automations_to_cron()
--      branch (d) could never recreate them; their SQL is recovered verbatim from
--      the migrations that scheduled them.
--
-- BOTH LAYERS. sync_automations_to_cron() branch (c) makes the REGISTRY schedule
-- win, so a cron.alter_job alone would be reverted at the next reconcile. Every
-- change writes admin_automations.schedule (matched the way the reconciler matches:
-- coalesce(action->>'jobname', slug) = jobname) AND cron.job.
--
-- IDEMPOTENT. A (jobname, reason) pair that is already logged is skipped, so a
-- re-run never stretches a stretched schedule a second time.

create table if not exists public.cron_schedule_change_log (
  id            bigint generated always as identity primary key,
  jobname       text not null,
  reason        text not null,
  from_schedule text,
  to_schedule   text not null,
  changed_at    timestamptz not null default now(),
  unique (jobname, reason)
);
alter table public.cron_schedule_change_log enable row level security;
revoke all on public.cron_schedule_change_log from anon, authenticated;
comment on table public.cron_schedule_change_log is
  'One row per deliberate cron schedule change (jobname, reason). To revert a change, '
  'reschedule to from_schedule through public.cron_reschedule_logged().';

create or replace function public.cron_reschedule_logged(
  p_jobname text, p_schedule text, p_reason text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_jobid bigint;
  v_old   text;
begin
  if exists (select 1 from public.cron_schedule_change_log l
              where l.jobname = p_jobname and l.reason = p_reason) then
    return false;
  end if;

  select j.jobid, j.schedule into v_jobid, v_old from cron.job j where j.jobname = p_jobname;
  if v_jobid is null then
    -- No live cron: carry the change on the registry only, so a later re-enable
    -- lands in the new slot.
    select a.schedule into v_old from public.admin_automations a
     where coalesce(a.action->>'jobname', a.slug) = p_jobname limit 1;
    if v_old is null then return false; end if;
  end if;
  if v_old = p_schedule then return false; end if;

  update public.admin_automations a
     set schedule = p_schedule, updated_at = now()
   where coalesce(a.action->>'jobname', a.slug) = p_jobname
      or a.slug = lower(regexp_replace(p_jobname, '[^a-zA-Z0-9]+', '_', 'g'));

  if v_jobid is not null then
    perform cron.alter_job(v_jobid, schedule => p_schedule);
  end if;

  insert into public.cron_schedule_change_log (jobname, reason, from_schedule, to_schedule)
  values (p_jobname, p_reason, v_old, p_schedule);
  return true;
end
$fn$;
revoke all on function public.cron_reschedule_logged(text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A. Throttles.
-- ---------------------------------------------------------------------------
do $throttle$
declare
  r record;
begin
  for r in
    select * from (values
      -- 18 s every minute = 435 CPU-min/day. Still cycles all three entity types:
      -- the type is picked by (epoch/60) % 3, and 5 and 3 are coprime.
      ('entity_tag_reconcile',             '*/5 * * * *'),
      -- 286k rows examined/day each, 0 changed. New pairs wait at most an hour.
      ('dedup_event_batch',                '17 * * * *'),
      ('dedup_venue_batch',                '22 * * * *'),
      -- 108 s per run, every 15 min.
      ('review_automatic_resolution',      '27 * * * *'),
      ('business-brand-quality-refresh',   '41 * * * *'),
      ('event_quality_cluster_refresh',    '52 * * * *'),
      ('review_europlus_city_placeholders','*/15 * * * *'),
      ('admin_navigation_counts_refresh',  '*/15 * * * *'),
      ('event_quality_scan',               '3-59/15 * * * *'),
      ('review_autonomy',                  '6-59/30 * * * *'),
      ('marketplace_facet_base_refresh',   '31 * * * *'),
      ('cities_directory_refresh',         '*/30 * * * *'),
      ('review_grouped_snapshot',          '*/5 * * * *'),
      ('review_summary_cache',             '*/10 * * * *'),
      -- Ran hourly and rewrote ~36k events/day (~1.5k per run), each write
      -- fanning out through content_revisions and the search reindex. Every six
      -- hours, not nightly: the batch per run is fixed, so a daily cadence would
      -- cut its throughput 24x and let trust decay go stale.
      ('event_trust_recompute',            '10 */6 * * *')
    ) as v(jobname, sched)
  loop
    perform public.cron_reschedule_logged(r.jobname, r.sched, 'load_relief_throttle_2026_12');
  end loop;
end
$throttle$;

-- ---------------------------------------------------------------------------
-- B. Stretch the nightly window [02:00, 06:30) onto [02:00, 15:30).
-- ---------------------------------------------------------------------------
create or replace function pg_temp.stretch_schedule(p_schedule text)
returns text language plpgsql immutable as $s$
declare
  m text[];
  t int;
  t2 int;
begin
  m := regexp_match(p_schedule, '^(\d{1,2}) (\d{1,2}) (\S+ \S+ \S+)$');
  if m is null then return null; end if;
  t := m[2]::int * 60 + m[1]::int;
  if t < 120 or t >= 390 then return null; end if;
  t2 := 120 + (t - 120) * 3;
  return (t2 % 60)::text || ' ' || (t2 / 60)::text || ' ' || m[3];
end
$s$;

do $stretch$
declare
  r record;
  v_new text;
begin
  -- Live cron jobs (the registry is updated alongside by the helper).
  for r in
    select j.jobname, j.schedule from cron.job j
     where j.active
       and not exists (select 1 from public.cron_schedule_change_log l
                        where l.jobname = j.jobname and l.reason = 'load_relief_throttle_2026_12')
  loop
    v_new := pg_temp.stretch_schedule(r.schedule);
    if v_new is not null then
      perform public.cron_reschedule_logged(r.jobname, v_new, 'load_relief_stretch_2026_12');
    end if;
  end loop;

  -- Registry rows with no live cron (disabled, or awaiting recreation), so a later
  -- re-enable lands in the stretched slot rather than back in the crush.
  for r in
    select coalesce(a.action->>'jobname', a.slug) jobname, a.schedule
      from public.admin_automations a
     where a.schedule is not null
       and not exists (select 1 from cron.job j where j.jobname = coalesce(a.action->>'jobname', a.slug))
  loop
    v_new := pg_temp.stretch_schedule(r.schedule);
    if v_new is not null then
      perform public.cron_reschedule_logged(r.jobname, v_new, 'load_relief_stretch_2026_12');
    end if;
  end loop;
end
$stretch$;

-- ---------------------------------------------------------------------------
-- C. Restore the jobs that auto-paused on the saturation timeout. Each command is
--    the one that last scheduled it, with a 300 s ceiling where it had none.
-- ---------------------------------------------------------------------------
do $restore$
declare
  r record;
  v_sched text;
  v_cmd text;
begin
  for r in
    select * from (values
      ('city_quality_issue_sync',
       $c$set statement_timeout = '300s'; select public.run_city_quality_issue_sync(10000);$c$, null::text),
      ('content_identity_audit',
       $c$set statement_timeout='120s'; select public.run_content_identity_audit();$c$, '23 * * * *'),
      ('cron_failure_sweep',
       $c$set statement_timeout='120s'; select public.run_cron_failure_sweep();$c$, null),
      ('data_normalization_guard',
       $c$set statement_timeout='300s'; select public.run_data_normalization_guard();$c$, null),
      ('event_completeness_recompute',
       $c$set statement_timeout = '240s'; select public.run_event_completeness_recompute(6000);$c$, null),
      ('marketplace_quality_recompute',
       $c$set statement_timeout = '900s'; select public.run_marketplace_quality_recompute(7000);$c$, null),
      ('tag_assignment_reconcile',
       $c$set statement_timeout='300s'; select public.run_tag_assignment_reconcile();$c$, null),
      ('tag_quality_recompute',
       $c$set statement_timeout='300s'; select public.run_tag_quality_recompute();$c$, null)
    ) as v(slug, cmd, sched_override)
  loop
    -- Only rows that are still paused; a row someone else already restored is left alone.
    if not exists (select 1 from public.admin_automations a
                    where a.slug = r.slug and a.enabled = false) then
      continue;
    end if;

    if r.sched_override is not null then
      perform public.cron_reschedule_logged(r.slug, r.sched_override, 'load_relief_restore_2026_12');
    end if;

    update public.admin_automations a
       set action = jsonb_set(a.action, '{command}', to_jsonb(r.cmd)),
           enabled = true,
           consecutive_failures = 0,
           updated_at = now()
     where a.slug = r.slug
    returning a.schedule into v_sched;

    v_cmd := public.admin_automation_effective_command(r.slug, r.cmd);
    if v_sched is not null
       and not exists (select 1 from cron.job j where j.jobname = r.slug) then
      perform cron.schedule(r.slug, v_sched, v_cmd);
    end if;
  end loop;
end
$restore$;

-- review_case_reconcile: a `cron` row with a stored command; the reconciler can
-- recreate it, so restoring is enabled=true plus a lower cadence (it timed out at
-- every 5 min).
do $rcr$
begin
  if exists (select 1 from public.admin_automations where slug = 'review_case_reconcile' and enabled = false) then
    perform public.cron_reschedule_logged('review_case_reconcile', '1-59/15 * * * *', 'load_relief_restore_2026_12');
    update public.admin_automations
       set enabled = true, consecutive_failures = 0, updated_at = now()
     where slug = 'review_case_reconcile';
    if not exists (select 1 from cron.job where jobname = 'review_case_reconcile') then
      perform cron.schedule('review_case_reconcile', '1-59/15 * * * *',
        (select public.admin_automation_effective_command(a.slug, a.action->>'command')
           from public.admin_automations a where a.slug = 'review_case_reconcile'));
    end if;
  end if;
end
$rcr$;

-- ---------------------------------------------------------------------------
-- Postconditions: hard on the state this file exists to reach.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_bad int;
begin
  -- P1: every live job still matching the old window must be one this file moved
  -- (its current schedule is the logged target) or a fixed point of the mapping
  -- (02:00 maps onto itself). A band test would be vacuous here, because the old
  -- window's hours are also inside the new band.
  select count(*) into v_bad from cron.job j
   where j.active
     and pg_temp.stretch_schedule(j.schedule) is not null
     and pg_temp.stretch_schedule(j.schedule) <> j.schedule
     and not exists (select 1 from public.cron_schedule_change_log l
                      where l.jobname = j.jobname and l.to_schedule = j.schedule
                        and l.reason like 'load_relief_%');
  if v_bad > 0 then
    raise exception 'P1 failed: % live job(s) still scheduled in 02:00-06:30 and not stretched', v_bad;
  end if;

  -- P2: every changed job agrees across registry and cron (the reconciler would
  -- otherwise revert it).
  select count(*) into v_bad
    from public.cron_schedule_change_log l
    join cron.job j on j.jobname = l.jobname
    join public.admin_automations a on coalesce(a.action->>'jobname', a.slug) = l.jobname
   where l.reason like 'load_relief_%' and a.enabled and a.schedule is distinct from j.schedule
     and l.id = (select max(l2.id) from public.cron_schedule_change_log l2 where l2.jobname = l.jobname);
  if v_bad > 0 then
    raise exception 'P2 failed: % changed job(s) differ between admin_automations.schedule and cron.job', v_bad;
  end if;

  -- P3: every restored rpc row now carries a command, so the reconciler can recreate it.
  select count(*) into v_bad from public.admin_automations
   where slug in ('city_quality_issue_sync','content_identity_audit','cron_failure_sweep',
                  'data_normalization_guard','event_completeness_recompute',
                  'marketplace_quality_recompute','tag_assignment_reconcile','tag_quality_recompute')
     and enabled and action->>'command' is null;
  if v_bad > 0 then
    raise exception 'P3 failed: % restored job(s) have no stored command', v_bad;
  end if;
end
$verify$;
