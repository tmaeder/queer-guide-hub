-- Five hourly jobs run every 3 hours instead (user decision, 2026-12-23).
--
-- Measured run times: review_worklist_refresh ~93 s, admin_review_queue_top_refresh ~78 s,
-- admin_review_counts_refresh ~65 s, event_quality_cluster_refresh ~113 s,
-- visibility_score_batch ~100 s. None has a single slow step left to fix; together they
-- spent ~7.5 min of a 2-core database every hour. Every 3 hours cuts that by two thirds.
--
-- What gets later, and what does not:
--   * admin review queue: NEW items enter up to 3 h later and the /admin totals can be up
--     to 3 h old. Decided items still leave at once: decide_admin_review_case writes
--     admin_review_cases directly, and the page-1 snapshot holds only ids, reading every
--     item live.
--   * event_quality_cluster_refresh: description/image reuse findings lag up to 3 h.
--   * visibility_score_batch: 500 scores per run, so a third of the throughput.
-- The hours are staggered so no two of these start in the same hour.
-- The registry schedule is canonical; both it and the live cron are set, and a missing
-- cron job (fresh or CI database) is left to the registry.

do $every3h$
declare
  r record;
  v_job bigint;
begin
  for r in
    select * from (values
      ('review_worklist_refresh',        '12 */3 * * *'),
      ('admin_review_queue_top_refresh', '7 1-23/3 * * *'),
      ('admin_review_counts_refresh',    '47 2-23/3 * * *'),
      ('event_quality_cluster_refresh',  '52 1-23/3 * * *'),
      ('visibility_score_batch',         '53 2-23/3 * * *')
    ) as t(slug, schedule)
  loop
    update public.admin_automations set schedule = r.schedule where slug = r.slug;
    select jobid into v_job from cron.job
     where jobname = (select coalesce(a.action->>'jobname', a.slug)
                        from public.admin_automations a where a.slug = r.slug);
    if v_job is null then
      raise notice '% has no cron job; schedule left to the registry', r.slug;
    else
      perform cron.alter_job(v_job, schedule => r.schedule);
    end if;
  end loop;
end
$every3h$;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('review_worklist_refresh', 'admin_review_queue_top_refresh',
                    'admin_review_counts_refresh', 'event_quality_cluster_refresh',
                    'visibility_score_batch')
     and (a.schedule !~ '^[0-9]{1,2} [0-9*-]+/3 \* \* \*$'
          or (j.jobid is not null and j.schedule is distinct from a.schedule));
  if v_bad <> 0 then
    raise exception 'P1 failed: % job(s) not every 3 hours in registry and cron', v_bad;
  end if;
end
$verify$;
