-- Nightly crons stuck at the 120s pg_cron statement timeout, and crons the
-- 2026-12-07 load spike auto-paused.
--
-- Measured on prod 2026-12-08.
--
-- 1. Nine daily SQL jobs ran 20-40s on 12-01 and crept to 100-120s by 12-06
--    in lockstep (kink_tag_fill 20 -> 39 -> 64 -> 82 -> 99 -> 112s, then
--    failed at exactly 120s on 12-07 and 12-08). The whole instance slowed
--    while the review crons added on 12-01 ran (cut on 12-07 17:00 by #6350),
--    but these still failed the following night. run_tag_category_resync(2000)
--    measured off-peak at 06:00: 114.5s, 0 rows changed. They are once-a-day
--    jobs, so a 300s ceiling costs nothing on a night they finish early.
--    event_quality_cluster_refresh already had 240s and failed at 240s after
--    runs of 160s and 181s, so it gets 360s.
--    Same fix as #6345 (gate_snapshots_refresh): a SET prefix on the command.
--    cron-type rows change in the registry AND the live job; rpc-type rows have
--    no registry command (scheduled by their own migration), so only the job.
--
-- 2. city_completeness_recompute / city_trust_recompute (City Truth Engine)
--    ran 76-94s, then timed out at 120s four nights running (12-05..12-08),
--    auto-paused, and the nightly sync unscheduled them. They are rpc rows, so
--    the sync cannot reschedule them: re-enabled and rescheduled here with 300s.
--
-- 3. vn_drain_validate / vn_drain_dedup / vn_drain_review, city_drain_review
--    and city_alias_harvest auto-paused on 2026-12-07 16:00-23:30. Every
--    failure was an edge-function 500 whose log reads "canceling statement due
--    to statement timeout" (the 8s PostgREST ceiling during the spike), not a
--    code defect; all had successful runs the same days. With
--    venue_ingestion_queue also paused, the venue backstop being off left venue
--    staging with no path to commit (0 venues created on 12-08). Re-enabled,
--    and rescheduled through admin_automation_effective_command so the live job
--    carries the run-tracking wrapper the reconciler would derive.
--
-- Not changed: the *_ingestion_queue parents (rollout flags, own canaries),
-- business_brand_quality_refresh (every 15 min, kept off while the instance
-- is CPU-starved), and jobs paused since October.

do $timeouts$
declare
  r record;

begin
  for r in
    select * from (values
      ('kink_tag_fill',                 '300s'),
      ('observance_link',               '300s'),
      ('observance_news_link',          '300s'),
      ('search_term_df_refresh',        '300s'),
      ('venue_coord_snap',              '300s'),
      ('tag_category_resync',           '300s'),
      ('tag_assignment_reconcile',      '300s'),
      ('tag_cooccurrence_relations',    '300s'),
      ('event_quality_cluster_refresh', '360s')
    ) as v(slug, t)
  loop
    -- Registry first (cron-type rows only), with any earlier SET prefix removed.
    update public.admin_automations a
       set action = jsonb_set(a.action, '{command}', to_jsonb(
             format('SET statement_timeout=%L; ', r.t)
             || btrim(regexp_replace(a.action->>'command', '^\s*SET statement_timeout\s*=\s*''[^'']*''\s*;\s*', '', 'i')))),
           updated_at = now()
     where a.slug = r.slug
       and a.action->>'type' = 'cron'
       and a.action->>'command' is not null;

    perform cron.alter_job(j.jobid, command =>
        format('SET statement_timeout=%L; ', r.t)
        || btrim(regexp_replace(j.command, '^\s*SET statement_timeout\s*=\s*''[^'']*''\s*;\s*', '', 'i')))
       from public.admin_automations a
       join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
      where a.slug = r.slug;
  end loop;
end
$timeouts$;

do $city_recompute$
declare
  r record;
begin
  for r in
    select a.slug, coalesce(a.action->>'jobname', a.slug) jobname, a.schedule, a.action->>'fn' fn
      from public.admin_automations a
     where a.slug in ('city_completeness_recompute', 'city_trust_recompute')
       and a.action->>'fn' is not null and a.schedule is not null
  loop
    update public.admin_automations
       set enabled = true, consecutive_failures = 0, updated_at = now()
     where slug = r.slug;
    perform cron.schedule(r.jobname, r.schedule,
      format('SET statement_timeout=''300s''; SELECT public.%I();', r.fn));
  end loop;
end
$city_recompute$;

do $backstops$
declare
  r record;
begin
  for r in
    select a.slug, coalesce(a.action->>'jobname', a.slug) jobname, a.schedule,
           public.admin_automation_effective_command(a.slug, a.action->>'command') cmd
      from public.admin_automations a
     where a.slug in ('vn_drain_validate', 'vn_drain_dedup', 'vn_drain_review',
                      'city_drain_review', 'city_alias_harvest')
       and a.action->>'type' = 'cron' and a.schedule is not null
  loop
    update public.admin_automations
       set enabled = true, consecutive_failures = 0, updated_at = now()
     where slug = r.slug;
    perform cron.schedule(r.jobname, r.schedule, r.cmd);
  end loop;
end
$backstops$;

do $verify$
declare
  v_bad int;
begin
  -- Only rows that exist are checked: a fresh database may carry none of them.
  select count(*) into v_bad
    from (values
      ('kink_tag_fill','300s'),('observance_link','300s'),('observance_news_link','300s'),
      ('search_term_df_refresh','300s'),('venue_coord_snap','300s'),('tag_category_resync','300s'),
      ('tag_assignment_reconcile','300s'),('tag_cooccurrence_relations','300s'),
      ('event_quality_cluster_refresh','360s'),
      ('city_completeness_recompute','300s'),('city_trust_recompute','300s')
    ) as v(slug, t)
    join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where j.jobid is null
      or position(format('SET statement_timeout=%L;', v.t) in j.command) <> 1
      or (a.action->>'type' = 'cron'
          and position(format('SET statement_timeout=%L;', v.t) in a.action->>'command') <> 1);
  if v_bad <> 0 then
    raise exception 'nightly cron timeouts: % job(s) not applied', v_bad;
  end if;

  select count(*) into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('vn_drain_validate','vn_drain_dedup','vn_drain_review',
                    'city_drain_review','city_alias_harvest',
                    'city_completeness_recompute','city_trust_recompute')
     and (not a.enabled or j.jobid is null or not j.active);
  if v_bad <> 0 then
    raise exception 'paused crons: % not re-enabled and scheduled', v_bad;
  end if;
end
$verify$;
