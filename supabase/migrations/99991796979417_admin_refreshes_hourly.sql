-- Run the admin review refreshes and the CI gate snapshots hourly.
--
-- The database is a 2-core instance (max_parallel_workers 2, 8 GB) and was
-- CPU-starved on 2026-12-11: a 10k-row count from memory took 210-358 ms
-- instead of ~3 ms, and public pages (events list, homepage line pool, tags)
-- logged several hundred statement timeouts per hour. Measured with
-- pg_stat_statements over 08:29-08:51 UTC, keyed per (role, query, top-level):
-- queries kept 2.6 sessions busy on average, 37% of it scheduled jobs.
--
-- These five jobs are admin-only bookkeeping, and together with the admin work
-- summary they were about 10.6% of all database time in that window:
--
--   job                              was            per run
--   review_worklist_refresh          4-59/15        ~61 s
--   admin_review_queue_top_refresh   */10           ~48 s
--   gate_snapshots_refresh           3-59/20        ~65 s
--   admin_review_counts_refresh      11-59/20       ~32 s
--
-- Hourly, at staggered minutes so no two start together. What gets slower:
-- /admin review badges and page-1 ordering can be up to an hour old (item
-- payloads are read live, so a stale snapshot cannot show a stale title), and
-- the PR gates read gate_snapshots up to 90 minutes old. The health checks and
-- the CI snapshot age limit move in the same PR so they do not fail on the new
-- cadence.
--
-- The registry schedule is canonical: sync_automations_to_cron() branch (c)
-- rewrites a drifted cron.job schedule FROM the registry. So both are set, the
-- registry for durability and cron.alter_job so it applies now.

do $hourly$
declare
  r record;
  v_job bigint;
begin
  for r in
    select * from (values
      ('review_worklist_refresh',        '19 * * * *'),
      ('admin_review_queue_top_refresh', '7 * * * *'),
      ('gate_snapshots_refresh',         '33 * * * *'),
      ('admin_review_counts_refresh',    '47 * * * *')
    ) as t(slug, schedule)
  loop
    update public.admin_automations set schedule = r.schedule where slug = r.slug;
    select jobid into v_job from cron.job
     where jobname = (select coalesce(a.action->>'jobname', a.slug)
                        from public.admin_automations a where a.slug = r.slug);
    -- Soft precondition: a fresh or CI database may have neither row.
    if v_job is null then
      raise notice '% has no cron job; schedule left to the registry', r.slug;
    else
      perform cron.alter_job(v_job, schedule => r.schedule);
    end if;
  end loop;
end
$hourly$;

do $verify$
declare
  v_bad int;
begin
  -- Every registered job of the four now runs hourly, registry and cron alike.
  select count(*) into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('review_worklist_refresh', 'admin_review_queue_top_refresh',
                    'gate_snapshots_refresh', 'admin_review_counts_refresh')
     and (a.schedule !~ '^[0-9]{1,2} \* \* \* \*$'
          or (j.jobid is not null and j.schedule is distinct from a.schedule));
  if v_bad <> 0 then
    raise exception 'P1 failed: % admin refresh job(s) not hourly in registry and cron', v_bad;
  end if;
end
$verify$;
