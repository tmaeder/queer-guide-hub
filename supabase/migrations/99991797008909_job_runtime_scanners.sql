-- Third family on the job runtime: the every-minute scanners.
--
--   news_fill_rss             source-rss-news            every minute
--   festival_programme_scan   source-festival-programme  every minute
--   prideplaces_weekly_sync   source-prideplaces         weekly (starts a scan)
--
-- Measured over the 24 hours before this migration (edge function logs):
-- source-rss-news 1,451 calls, p50 2.7s, p90 4.6s, max 20.5s; source-festival-
-- programme 1,439 calls, p50 3.5s, p90 6.5s, max 30.0s. A call never outlasts
-- its minute, so the runtime's one-open-job-per-automation rule changes
-- nothing about how often they run. What it does change is that the outcome
-- of each call is recorded when the call returns, instead of by the reaper.
--
-- THE TICK MOVES TO EVERY 30 SECONDS. With a one-minute tick, a scanner that
-- enqueues in the same minute after the tick has fired waits a full minute to
-- be claimed, and the next minute's enqueue then finds that job still open and
-- is recorded as a skip -- roughly halving the scan rate. A 30-second tick
-- claims every enqueue within 30 seconds, well before the next one. An idle
-- tick still posts nothing (the command is conditional); the cost is one
-- extra run row per minute for job_runtime_tick.
--
-- The two every-minute scanners get priority 10 (the default is 100), so a
-- batch of daily fills due in the same minute cannot hold them back.
--
-- NOT ADOPTED: prideplaces_scan_continue. Its command posts once per running
-- scan row with that row's run_id in the body, and only when such a row
-- exists, so it is not one fixed call. The adopt function would refuse it
-- (its body is not a literal), and P2 below keeps it on its legacy path.
--
-- ROLLBACK, per scanner: select public.job_runtime_revert_automation('<slug>');
-- and for the tick: update public.admin_automations set schedule = '* * * * *'
-- where slug = 'job_runtime_tick'; plus cron.alter_job on its job.

do $adopt$
declare
  r record;
  v_out text;
begin
  for r in
    select * from (values
      ('news_fill_rss',           'source-rss-news',           10),
      ('festival_programme_scan', 'source-festival-programme', 10),
      ('prideplaces_weekly_sync', 'source-prideplaces',        null)
    ) as t(slug, fn, prio)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if r.prio is not null then
      update public.admin_automations
      set action = jsonb_set(action, '{job,priority}', to_jsonb(r.prio))
      where slug = r.slug and action ? 'job';
    end if;
  end loop;
end
$adopt$;

-- The tick: registry first (the nightly reconciler makes the registry
-- schedule win), then the live cron so the change does not wait for it.
update public.admin_automations
set schedule = '30 seconds'
where slug = 'job_runtime_tick' and schedule is distinct from '30 seconds';

do $tick$
declare
  v_jobid bigint;
begin
  select j.jobid into v_jobid
  from cron.job j
  join public.admin_automations a on a.slug = 'job_runtime_tick'
  where j.jobname = coalesce(a.action->>'jobname', a.slug) and a.enabled;
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, schedule => '30 seconds');
  end if;
end
$tick$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  -- P1: each adopted scanner is scheduled as an enqueue, keeps its rollback
  -- input, and the two every-minute ones carry their priority.
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.slug in ('news_fill_rss', 'festival_programme_scan', 'prideplaces_weekly_sync')
    and a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.slug <> 'prideplaces_weekly_sync'
          and coalesce((a.action->'job'->>'priority')::integer, 100) <> 10)
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: scanners not in their adopted state: %', v_bad;
  end if;

  -- P2: the per-row continuation stays on its legacy path (see the header).
  if exists (select 1 from public.admin_automations
             where slug = 'prideplaces_scan_continue' and action ? 'job') then
    raise exception 'P2 failed: prideplaces_scan_continue was moved onto the runtime';
  end if;

  -- P3: the tick runs every 30 seconds in the registry, and in pg_cron when enabled.
  if exists (
    select 1 from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
    where a.slug = 'job_runtime_tick'
      and (a.schedule <> '30 seconds' or (a.enabled and j.schedule is distinct from '30 seconds'))
  ) then
    raise exception 'P3 failed: job_runtime_tick is not on a 30-second schedule';
  end if;
end
$verify$;
