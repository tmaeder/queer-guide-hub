-- Move nine hourly jobs off minute :19/:20, where most of them never started.
--
-- Every hour at :20 about 15 pg_cron jobs end as `failed` with return message
-- `job startup timeout`, roughly ten seconds after they were due. Measured on
-- prod over the 24 hours to 2026-12-12 07:20 UTC: 358 startup timeouts at :20,
-- one in every hour, and 40 at all other minutes combined. pg_cron runs here
-- with cron.use_background_workers = off, so each job opens its own libpq
-- connection, capped by cron.max_running_jobs = 32, on a 2-core instance.
--
-- Two things meet at :20:
--   * it is one of the densest minutes (about 53 runs an hour start in it,
--     the same as :00), and
--   * review_worklist_refresh starts at :19 and runs 55-135 s (avg 79 s),
--     so it is still holding a CPU when the :20 burst arrives. :00 has the
--     same burst and no heavy job in front of it, and has zero timeouts.
--
-- The damage is concentrated in the hourly :20 jobs, whose only chance each
-- hour is that one minute (24 h, successful runs of 24):
--
--   job                            ok   startup timeouts   avg run
--   visibility_score_batch          2         22             78 s
--   venue_centroid_repair           3         21             16 s
--   cron_failure_sweep              4         20             37 s
--   wf-marketplace-sync-merchants   5         19             1 s
--   guide-editorial-review-due     12         12             0.2 s
--   staging_review_sweep           14         10             9 s
--   content_revision_prune         23          1             14 s
--   event_type_title_fill          24          0             13 s
--
-- A startup timeout is recorded as a `partial` run, which never moves
-- consecutive_failures, so none of these ever auto-paused or showed red: they
-- read healthy while running one hour in five or six.
--
-- Each job keeps its hourly cadence and moves to its own minute, chosen among
-- the sparsest minutes of the hour (15-22 jobs, away from the :x0/:x5 bursts)
-- and with room for its longest observed run before the next burst. The
-- worklist refresh moves to :12, which keeps the four admin refreshes on
-- distinct minutes (:07, :12, :33, :47). Nothing here depends on the minute: each
-- job reads a cursor or a window, not "the last 60 minutes since :20".
--
-- Registry first (sync_automations_to_cron rewrites a drifted cron schedule
-- from it), then cron.alter_job so it applies now. Undo: set the old schedule
-- in admin_automations and on the cron job.

do $schedule$
declare
  r record;
  v_job bigint;
begin
  for r in
    select * from (values
      ('review_worklist_refresh',       '12 * * * *'),
      ('visibility_score_batch',        '53 * * * *'),
      ('venue_centroid_repair',         '59 * * * *'),
      ('cron_failure_sweep',            '29 * * * *'),
      ('wf_marketplace_sync_merchants', '3 * * * *'),
      ('guide_editorial_review_due',    '21 * * * *'),
      ('staging_review_sweep',          '9 * * * *'),
      ('content_revision_prune',        '39 * * * *'),
      ('event_type_title_fill',         '57 * * * *')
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
$schedule$;

do $verify$
declare
  v_bad int;
begin
  -- P1: every registered job of the nine is hourly, off :19/:20, and its cron
  -- job (when present) carries the registry schedule.
  select count(*) into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('review_worklist_refresh', 'visibility_score_batch',
                    'venue_centroid_repair', 'cron_failure_sweep',
                    'wf_marketplace_sync_merchants', 'guide_editorial_review_due',
                    'staging_review_sweep', 'content_revision_prune',
                    'event_type_title_fill')
     and (a.schedule !~ '^[0-9]{1,2} \* \* \* \*$'
          or split_part(a.schedule, ' ', 1) in ('19', '20')
          or (j.jobid is not null and j.schedule is distinct from a.schedule));
  if v_bad <> 0 then
    raise exception 'P1 failed: % moved job(s) not hourly off :19/:20 in registry and cron', v_bad;
  end if;

  -- P2: no two of the nine start in the same minute.
  select count(*) - count(distinct split_part(a.schedule, ' ', 1)) into v_bad
    from public.admin_automations a
   where a.slug in ('review_worklist_refresh', 'visibility_score_batch',
                    'venue_centroid_repair', 'cron_failure_sweep',
                    'wf_marketplace_sync_merchants', 'guide_editorial_review_due',
                    'staging_review_sweep', 'content_revision_prune',
                    'event_type_title_fill');
  if v_bad <> 0 then
    raise exception 'P2 failed: % moved job(s) share a start minute', v_bad;
  end if;
end
$verify$;
