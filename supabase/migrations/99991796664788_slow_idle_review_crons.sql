-- Run three admin-review crons less often. Measured 2026-12-07 on a database
-- whose CPU was the bottleneck for public search (search_hybrid 2-12 s, 503s):
--
--   review_automatic_resolution     every 1 min, ~48 s/run, 2,779 s/hour.
--     A dry run with its real batch (40) took 97 s and found nothing to do in
--     any branch; with batch 0 it took 8.7 s, so the cost is the per-minute
--     search for candidates, not work done.
--   admin_review_queue_top_refresh  every 2 min, ~79 s/run, 2,291 s/hour.
--     The busiest tables mark its sources dirty continuously, so the
--     "only if changed" refresh rebuilds on nearly every tick.
--   review_worklist_refresh         every 5 min, ~52 s/run, 627 s/hour.
--
-- Cost: admin review lists may be up to 10-15 minutes stale. The registry is
-- canonical (sync_automations_to_cron applies schedule drift from it), so both
-- the row and the live job are set.
with want(slug, sched) as (values
  ('review_automatic_resolution', '7-59/15 * * * *'),
  ('admin_review_queue_top_refresh', '*/10 * * * *'),
  ('review_worklist_refresh', '4-59/15 * * * *'))
update public.admin_automations a set schedule = w.sched
from want w where a.slug = w.slug and a.schedule is distinct from w.sched;

do $$
declare r record;
begin
  for r in
    select j.jobid, a.schedule from cron.job j
    join public.admin_automations a on a.slug = j.jobname
    where j.jobname in ('review_automatic_resolution','admin_review_queue_top_refresh','review_worklist_refresh')
      and j.schedule is distinct from a.schedule
  loop
    perform cron.alter_job(r.jobid, schedule => r.schedule);
  end loop;
end $$;
