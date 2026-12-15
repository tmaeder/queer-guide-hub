-- Move two nightly jobs out of the 04:xx window, where pg_cron stops starting jobs.
--
-- Since 2026-12-12 the pg_cron launcher (cron.use_background_workers = off) has
-- started no job for minutes at a time on every night, at 03:25-03:42,
-- 04:21-04:25 and 04:40-04:43. Every job due in those minutes ends as
-- `job startup timeout`: 22 at :45/:55 on 2026-12-15 alone, and the same on
-- the three nights before. Two of the stalls end at the exact moment one job
-- is cancelled by its own statement timeout:
--
--   job                       old schedule   last 4 nights                  stall ends
--   city_quality_issue_sync   20 4 * * *     cancelled at 300 s, 12-14/15   04:25:07 -> 04:25:11
--   dedup_truth_marketplace   40 4 * * *     cancelled at 155-172 s, 4/4    04:42:46 -> 04:42:48
--
-- The launcher showed no heavyweight-lock blockers, so the mechanism is not
-- established; the correlation is. 04:xx also carries ten dedup_truth_* jobs
-- five minutes apart plus a dozen other dailies on a 2-core instance. Both
-- jobs move to hours with no daily load besides two light jobs at 01:20 and
-- 01:30, at :44, the sparsest minute of the hour (measured 01:00-02:00 on
-- 2026-12-15: 25 runs, none over 4 s, against 46-51 at :40/:45/:50):
--
--   city_quality_issue_sync   -> 44 1 * * *
--   dedup_truth_marketplace   -> 44 0 * * *
--
-- Neither depends on another nightly job: city_quality_issue_sync reads the
-- current city rows and findings (the 04:20 slot was chosen without an ordering
-- reason, 99991790194200), and dedup_truth_marketplace is one of ten
-- independent per-type jobs (20261211194153). The 03:25-03:42 stalls have no
-- single long job behind them and are not addressed here.
--
-- city_quality_issue_sync has a registry row (rpc type, so the reconciler
-- cannot schedule it): registry first, then cron.alter_job. The per-type
-- dedup_truth_* jobs have no registry rows of their own; the cron job is the
-- only copy of its schedule. Undo: set the old schedules back the same way.

do $schedule$
declare
  r record;
  v_job bigint;
begin
  for r in
    select * from (values
      ('city_quality_issue_sync', '44 1 * * *'),
      ('dedup_truth_marketplace', '44 0 * * *')
    ) as t(jobname, schedule)
  loop
    update public.admin_automations set schedule = r.schedule where slug = r.jobname;
    select jobid into v_job from cron.job where jobname = r.jobname;
    -- Soft precondition: a fresh or CI database may have no cron job.
    if v_job is null then
      raise notice '% has no cron job; nothing to reschedule', r.jobname;
    else
      perform cron.alter_job(v_job, schedule => r.schedule);
    end if;
  end loop;
end
$schedule$;

do $verify$
declare
  v_bad int;
begin
  -- P1: each cron job that exists carries its new schedule.
  select count(*) into v_bad
    from (values
      ('city_quality_issue_sync', '44 1 * * *'),
      ('dedup_truth_marketplace', '44 0 * * *')
    ) as t(jobname, schedule)
    join cron.job j on j.jobname = t.jobname
   where j.schedule is distinct from t.schedule;
  if v_bad <> 0 then
    raise exception 'P1 failed: % moved cron job(s) do not carry the new schedule', v_bad;
  end if;

  -- P2: the registry row agrees with its cron job, so the nightly reconciler
  -- cannot move it back.
  select count(*) into v_bad
    from public.admin_automations a
    join cron.job j on j.jobname = a.slug
   where a.slug = 'city_quality_issue_sync'
     and a.schedule is distinct from j.schedule;
  if v_bad <> 0 then
    raise exception 'P2 failed: city_quality_issue_sync registry and cron schedules differ';
  end if;
end
$verify$;
