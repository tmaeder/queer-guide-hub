-- Run six background crons less often. Each mostly finds nothing to do, or
-- feeds a surface that does not need minute-level freshness.
--
-- Measured on prod 2026-12-08 (cron.job_run_details, last 24h; probes run in
-- transactions forced to roll back):
--
--   review_queue_hygiene          */5   8.4 s  288 runs, 0 rows changed   2,425 s/day
--   podcast_deterministic_verdict */15 22.3 s  probe: 0 verdicts, 0 left  2,130 s/day
--   search_embeddings_reconcile   */30 21.5 s  probe: 0                   1,550 s/day
--   venue_thin_page_recompute     */30 45.4 s  probe: (0,0)               2,230 s/day
--   hotel_coverage_refresh        */15 29.8 s  feeds the admin Coverage tab only
--   refresh_entity_popularity     */30 54.4 s  feeds get_recommendations only
--
-- The instance is CPU-starved: PostgREST still hits its 8 s statement timeout
-- in bursts and those 500s auto-pause unrelated crons. This saves about
-- 10,700 DB-seconds a day. Work still gets picked up, just later.
--
-- The registry is canonical: each admin_automations row is updated and the
-- live cron job is aligned in the same statement.

do $schedule$
declare
  r record;
begin
  for r in
    select * from (values
      ('review_queue_hygiene',          '1 * * * *'),
      ('podcast_deterministic_verdict', '9 * * * *'),
      ('search_embeddings_reconcile',   '6 */2 * * *'),
      ('venue_thin_page_recompute',     '17 */2 * * *'),
      ('hotel_coverage_refresh',        '8 * * * *'),
      ('refresh_entity_popularity',     '23 */2 * * *')
    ) as v(slug, sched)
  loop
    update public.admin_automations
       set schedule = r.sched, updated_at = now()
     where slug = r.slug and schedule is distinct from r.sched;

    perform cron.alter_job(j.jobid, schedule => r.sched)
       from public.admin_automations a
       join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
      where a.slug = r.slug
        and j.schedule is distinct from r.sched;
  end loop;
end
$schedule$;

do $verify$
declare
  v_bad int;
begin
  -- A fresh or snapshot database may carry none of these rows; only a row that
  -- exists and still holds another schedule is a failure.
  select count(*) into v_bad
    from (values
      ('review_queue_hygiene',          '1 * * * *'),
      ('podcast_deterministic_verdict', '9 * * * *'),
      ('search_embeddings_reconcile',   '6 */2 * * *'),
      ('venue_thin_page_recompute',     '17 */2 * * *'),
      ('hotel_coverage_refresh',        '8 * * * *'),
      ('refresh_entity_popularity',     '23 */2 * * *')
    ) as v(slug, sched)
    left join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', v.slug)
   where (a.slug is not null and a.schedule is distinct from v.sched)
      or (j.jobid is not null and j.schedule is distinct from v.sched);
  if v_bad <> 0 then
    raise exception 'slow no-op crons: % schedule(s) not applied', v_bad;
  end if;
end
$verify$;
