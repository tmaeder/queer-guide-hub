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

-- Seven admin/quality maintenance jobs at one third of their previous
-- frequency (measured avg runtime over 3 h in brackets). None feeds a public
-- page in real time; gate snapshots stay well inside the 1 h staleness limit
-- the CI gate enforces.
--   marketplace-quality-dimensions            every 5 -> 15 min (46 s)
--   marketplace-quality-completion-supervisor every 10 -> 30 min (119 s, 13 of 18 runs timed out)
--   gate_snapshots_refresh                    every 10 -> 30 min (92 s)
--   venue_thin_page_recompute                 every 10 -> 30 min (53 s)
--   search_embeddings_reconcile               every 10 -> 30 min (61 s)
--   event_venue_link                          every 5 -> 15 min (35 s)
--   marketplace_facet_base_refresh            every 10 -> 30 min (77 s)
-- Matched on coalesce(action->>'jobname', slug), as sync_automations_to_cron does.
with want(jobname, sched) as (values
  ('marketplace-quality-dimensions', '4-59/15 * * * *'),
  ('marketplace-quality-completion-supervisor', '8-59/30 * * * *'),
  ('gate_snapshots_refresh', '3-59/30 * * * *'),
  ('venue_thin_page_recompute', '*/30 * * * *'),
  ('search_embeddings_reconcile', '6-59/30 * * * *'),
  ('event_venue_link', '*/15 * * * *'),
  ('marketplace_facet_base_refresh', '*/30 * * * *'))
update public.admin_automations a set schedule = w.sched
from want w
where coalesce(a.action->>'jobname', a.slug) = w.jobname and a.schedule is distinct from w.sched;

do $$
declare r record;
begin
  for r in
    select j.jobid, a.schedule from cron.job j
    join public.admin_automations a on coalesce(a.action->>'jobname', a.slug) = j.jobname
    where j.jobname in ('marketplace-quality-dimensions','marketplace-quality-completion-supervisor',
      'gate_snapshots_refresh','venue_thin_page_recompute','search_embeddings_reconcile',
      'event_venue_link','marketplace_facet_base_refresh')
      and j.schedule is distinct from a.schedule
  loop
    perform cron.alter_job(r.jobid, schedule => r.schedule);
  end loop;
end $$;
