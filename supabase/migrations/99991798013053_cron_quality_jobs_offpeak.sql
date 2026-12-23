-- Pause twelve heavy quality/backfill crons during the busiest hours.
--
-- Measured 2026-12-23: crons used ~2,600 of the ~2,880 CPU-minutes per day the
-- 2-core instance has, so anon page queries (3 s limit) on /venues and
-- /city/* timed out whenever the background was busy. Page traffic peaks
-- 13:00-22:59 UTC (45k-65k REST requests/h, against 33k-36k in 06:00-12:59).
--
-- These twelve jobs (~1,700 CPU-min/day together) are backlog drains,
-- linkers and quality scans; nothing a reader waits on. They keep their minute
-- pattern but run only in 23:00-12:59 UTC. That frees ~700 CPU-min across the
-- peak hours. health_signal_snapshots stays fresh for the 06:00 health check
-- (it accepts snapshots up to 8 h old).
--
-- cron_reschedule_logged writes the registry and cron.job and logs from/to in
-- cron_schedule_change_log; it is idempotent per reason, so reverting is a
-- second call with the old schedule. On a database without these jobs (the
-- schema-only CI replay) each call is a no-op.

do $$
declare
  v_reason constant text := 'offpeak: skip 13-22 UTC peak (2026-12-23 load relief)';
begin
  perform public.cron_reschedule_logged('health_signal_snapshot_refresh', '1-59/10 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('catalogue_knowledge_tag_check', '*/3 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('entity_tag_reconcile', '*/5 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('event_quality_scan', '3-59/15 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('event_venue_link', '*/15 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('event_tag_link', '1-59/10 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('review_literal_tags', '4-59/5 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('business-brand-quality-refresh', '41 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('review_default_deny', '*/5 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('business_spine_repair', '9-59/15 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('marketplace-quality-completion-supervisor', '8 0-12,23 * * *', v_reason);
  perform public.cron_reschedule_logged('review_unmapped_import_tags', '2-59/5 0-12,23 * * *', v_reason);
end
$$;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
  from cron.job
  where jobname in (
    'health_signal_snapshot_refresh',
    'catalogue_knowledge_tag_check',
    'entity_tag_reconcile',
    'event_quality_scan',
    'event_venue_link',
    'event_tag_link',
    'review_literal_tags',
    'business-brand-quality-refresh',
    'review_default_deny',
    'business_spine_repair',
    'marketplace-quality-completion-supervisor',
    'review_unmapped_import_tags'
  )
    and split_part(schedule, ' ', 2) <> '0-12,23';
  if v_bad > 0 then
    raise exception 'offpeak: % job(s) still run during the peak hours', v_bad;
  end if;
end
$verify$;
