-- Back off three background crons so public reads stop timing out.
--
-- Measured 2026-12-07 over one hour of cron.job_run_details, on an instance
-- with max_parallel_workers=2:
--
--   event_quality_scan              * * * * *   59 runs  3,291s busy  ~56s each
--   review_automatic_resolution     * * * * *   59 runs  2,972s busy  ~50s each
--   admin_review_queue_top_refresh  */2 * * * * 30 runs  2,450s busy  ~82s each
--
-- That is ~2.4 cores of sustained demand from three jobs, on top of the rest
-- of the schedule. Public reads queued behind it: rpc_venues_ranked (mean
-- 1.3s, max 3.0s over 17.5k calls) hit anon's 3s statement_timeout on most
-- calls, so the /venues "New this month" and "Editor's picks" rails rendered
-- empty, and e2e/offscreen-discovery.spec.ts failed every full Critical-paths
-- run that day.
--
-- The two scanners are backlog workers. Each run still processes its full
-- batch, so throughput drops with cadence, but no finding or decision is
-- lost. The measured yield was ~32 liveness clears and ~87 accepted findings
-- an hour. The third job refreshes an admin-only cache; 10 minutes
-- of staleness on an admin list is cheap next to a public page that renders
-- nothing. Offsets keep the three from starting in the same minute.
--
-- The registry is canonical: sync_automations_to_cron() branch (c) makes the
-- registry schedule win, so the registry row is updated and the live job is
-- aligned in the same statement. Nothing else about the jobs changes.

do $backoff$
declare
  r record;
begin
  for r in
    select * from (values
      ('event_quality_scan',             '3-59/5 * * * *'),
      ('review_automatic_resolution',    '1-59/5 * * * *'),
      ('admin_review_queue_top_refresh', '7-59/10 * * * *')
    ) as v(slug, sched)
  loop
    update public.admin_automations set schedule = r.sched
     where slug = r.slug and schedule is distinct from r.sched;
    perform cron.alter_job(j.jobid, schedule => r.sched)
       from cron.job j
      where j.jobname = r.slug and j.schedule is distinct from r.sched;
  end loop;
end
$backoff$;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
    from (values
      ('event_quality_scan',             '3-59/5 * * * *'),
      ('review_automatic_resolution',    '1-59/5 * * * *'),
      ('admin_review_queue_top_refresh', '7-59/10 * * * *')
    ) as v(slug, sched)
    left join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = v.slug
   -- A fresh or snapshot database may carry neither row; only a row that
   -- exists and still holds another schedule is a failure.
   where (a.slug is not null and a.schedule is distinct from v.sched)
      or (j.jobid is not null and j.schedule is distinct from v.sched);
  if v_bad <> 0 then
    raise exception 'background cron backoff: % schedule(s) not applied', v_bad;
  end if;
end
$verify$;
