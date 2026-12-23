-- Spread the fixed-time cron jobs that start together on quarter-hour minutes.
--
-- pg_cron allows 32 running jobs (cron.max_running_jobs). At 06:15, 06:30,
-- 06:45, 07:00 and 10:15 up to seven fixed daily jobs start in the same
-- minute as every hourly and every-N-minute job, 40-55 starts against ~22 in
-- an ordinary minute. The heavy daily ones each hold a slot for 3-5 minutes,
-- so the pool fills and jobs fail with "job startup timeout": 56 such
-- failures in the 06:00 hour on 2026-12-23, and over 7 days 5 of 7 runs of
-- venue_category_reclassify and village_completeness_recompute, 6 of 7 of
-- enrich-logos-events and ingestion_events_purge. The every-minute jobs at
-- those minutes (email ticks, search drain, the DAG stepper, the 30 s job
-- runtime kicks) fail with them; health_signal_snapshot_refresh lost 35 runs
-- a day this way.
--
-- New schedule (computed from 7 days of cron.job_run_details):
--   * every fixed-time job in hours 06, 07 and 10 keeps its relative order;
--     nothing moves earlier (so a job that waits on an earlier one still does);
--   * a heavy job (median > 30 s) starts at least 4 minutes after the previous
--     heavy job, on a minute ending in 3 or 8, the quietest minutes measured
--     (~20-24 starts against 25+ elsewhere), never on a 5-minute boundary;
--   * light jobs (enqueues, < 30 s) follow their predecessor and may share a minute.
-- 67 jobs move, by at most 28 minutes. Not changed: dedup_truth_news also
-- times out on its own query (6 of 7 runs, statement timeout), which spacing
-- does not fix.
--
-- Each move goes through cron_reschedule_logged(), which updates the registry
-- and cron.job together and records from/to in cron_schedule_change_log under
-- the reason below. Rollback: for each logged row, call
--   select cron_reschedule_logged(jobname, from_schedule, 'revert spread-burst-2026-12-23')
--     from cron_schedule_change_log where reason = 'spread-burst-2026-12-23';

do $spread$
declare r record; v_moved int := 0; v_skipped int := 0;
begin
  for r in
    select * from (values
    ('village_relink', '0 6 * * *', '3 6 * * *'), -- +3m heavy
    ('city_airport_link', '15 6 * * *', '18 6 * * *'), -- +3m heavy
    ('milestone_trust_recompute', '15 6 * * *', '23 6 * * *'), -- +8m heavy
    ('observance_link', '15 6 * * *', '28 6 * * *'), -- +13m heavy
    ('event_title_variant_dedup', '17 6 * * *', '28 6 * * *'), -- +11m
    ('feedback-story-titler-sweep', '21 6 * * *', '28 6 * * *'), -- +7m
    ('event_auto_archive', '30 6 * * *', '33 6 * * *'), -- +3m heavy
    ('feedback_auto_dedup', '30 6 * * *', '33 6 * * *'), -- +3m
    ('lavenderatlas-weekly-sync', '30 6 * * 1', '33 6 * * 1'), -- +3m
    ('venue_coord_snap', '30 6 * * *', '38 6 * * *'), -- +8m heavy
    ('wf-classify-personhood', '30 6 * * 1', '43 6 * * 1'), -- +13m heavy
    ('auto-escalate-stale-feedback', '39 6 * * *', '43 6 * * *'), -- +4m
    ('tag_prose_pass', '39 6 * * *', '43 6 * * *'), -- +4m
    ('enrich-logos-events', '45 6 * * *', '48 6 * * *'), -- +3m heavy
    ('milestone_quality_maintenance', '45 6 * * 2', '53 6 * * 2'), -- +8m heavy
    ('observance_news_link', '45 6 * * *', '58 6 * * *'), -- +13m heavy
    ('source-quality-alerts', '45 6 * * *', '3 7 * * *'), -- +18m heavy
    ('venue_category_reclassify', '45 6 * * *', '8 7 * * *'), -- +23m heavy
    ('village_completeness_recompute', '45 6 * * *', '13 7 * * *'), -- +28m heavy
    ('ev-fill-rheinfetisch', '54 6 * * 1', '13 7 * * 1'), -- +19m
    ('city_factual_sparql', '0 7 * * *', '13 7 * * *'), -- +13m
    ('data_invariants', '0 7 * * *', '18 7 * * *'), -- +18m heavy
    ('news_keyword_alerts_daily', '0 7 * * *', '23 7 * * *'), -- +23m heavy
    ('news_story_resplit', '0 7 * * *', '23 7 * * *'), -- +23m
    ('vn-fill-restrooms', '0 7 * * 4', '28 7 * * 4'), -- +28m heavy
    ('feedback-embed-sweep', '3 7 * * *', '28 7 * * *'), -- +25m
    ('purge-mailbox-emails', '3 7 * * *', '28 7 * * *'), -- +25m
    ('mp-fill-shopify', '6 7 * * *', '28 7 * * *'), -- +22m
    ('mp-fill-etsy', '12 7 * * *', '28 7 * * *'), -- +16m
    ('ev-fill-gaytravel4u', '15 7 * * *', '28 7 * * *'), -- +13m
    ('event_type_reclassify', '15 7 * * *', '33 7 * * *'), -- +18m heavy
    ('logo_identity_checks', '15 7 * * *', '38 7 * * *'), -- +23m heavy
    ('staging_auto_reject_stale', '15 7 * * *', '38 7 * * *'), -- +23m
    ('wf-enrich-country-stats', '15 7 * * *', '38 7 * * *'), -- +23m
    ('mp-fill-ohmyfantasy', '18 7 * * *', '38 7 * * *'), -- +20m
    ('city_corroboration', '21 7 * * *', '38 7 * * *'), -- +17m
    ('news_quality_recompute', '30 7 * * *', '43 7 * * *'), -- +13m heavy
    ('personality_auto_promote', '30 7 * * *', '43 7 * * *'), -- +13m
    ('village_trust_recompute', '30 7 * * *', '43 7 * * *'), -- +13m
    ('feedback_autotriage_sweep', '39 7 * * *', '43 7 * * *'), -- +4m
    ('geo_containment_sweep', '45 7 * * *', '48 7 * * *'), -- +3m heavy
    ('rule_accuracy', '45 7 * * *', '53 7 * * *'), -- +8m heavy
    ('venue_nonvenue_flag', '45 7 * * *', '58 7 * * *'), -- +13m heavy
    ('event_inherit_moat_from_venue', '0 10 * * 1', '3 10 * * 1'), -- +3m heavy
    ('feedback_stale_error_gc', '0 10 * * *', '3 10 * * *'), -- +3m
    ('geo_spine_drift_check', '0 10 * * *', '3 10 * * *'), -- +3m
    ('guide_picks_maintain', '0 10 * * *', '3 10 * * *'), -- +3m
    ('news_category_backfill', '0 10 * * *', '8 10 * * *'), -- +8m heavy
    ('personality_coverage_radar', '0 10 * * 1', '13 10 * * 1'), -- +13m heavy
    ('personality-geo-backfill', '0 10 * * *', '13 10 * * *'), -- +13m
    ('social_card_refresh', '0 10 * * *', '13 10 * * *'), -- +13m
    ('source_tripsit', '0 10 * * 2', '13 10 * * 2'), -- +13m
    ('tag_cooccurrence_relations', '0 10 * * *', '18 10 * * *'), -- +18m heavy
    ('dedup_truth_news', '15 10 * * *', '23 10 * * *'), -- +8m heavy
    ('existence_decision_venue', '15 10 * * *', '28 10 * * *'), -- +13m heavy
    ('ingestion_events_purge', '15 10 * * *', '33 10 * * *'), -- +18m heavy
    ('spots_drift_check', '15 10 * * *', '38 10 * * *'), -- +23m heavy
    ('venue_description_backfill', '15 10 * * *', '43 10 * * *'), -- +28m heavy
    ('venue_closure_decision', '15 10 * * *', '43 10 * * *'), -- +28m
    ('backfill-cities-images', '21 10 * * *', '43 10 * * *'), -- +22m
    ('existence_decision_event', '30 10 * * *', '43 10 * * *'), -- +13m
    ('feedback_stale_flag', '30 10 * * *', '43 10 * * *'), -- +13m
    ('hotel_safety_backfill', '30 10 * * 0', '43 10 * * 0'), -- +13m
    ('milestone_coverage_radar', '30 10 * * 1', '43 10 * * 1'), -- +13m
    ('personality-auto-tag', '30 10 * * *', '48 10 * * *'), -- +18m heavy
    ('tag_ontology_recompute', '30 10 * * *', '48 10 * * *'), -- +18m
    ('existence_decision_marketplace', '45 10 * * *', '53 10 * * *')  -- +8m heavy
    ) as m(jobname, from_schedule, to_schedule)
  loop
    -- Move only a job that still has the schedule this was computed from, so
    -- a later hand change is never overwritten.
    if exists (select 1 from cron.job j where j.jobname = r.jobname and j.schedule = r.from_schedule) then
      perform public.cron_reschedule_logged(r.jobname, r.to_schedule, 'spread-burst-2026-12-23');
      v_moved := v_moved + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  raise notice 'cron burst spread: % moved, % skipped (schedule changed or job absent)', v_moved, v_skipped;
end
$spread$;

do $verify$
declare v_bad int;
begin
  -- A moved job's cron and registry must agree on the new schedule.
  select count(*) into v_bad
    from public.cron_schedule_change_log l
    join cron.job j on j.jobname = l.jobname
   where l.reason = 'spread-burst-2026-12-23' and j.schedule <> l.to_schedule;
  if v_bad > 0 then raise exception '% spread jobs are not on their new schedule', v_bad; end if;
end
$verify$;
