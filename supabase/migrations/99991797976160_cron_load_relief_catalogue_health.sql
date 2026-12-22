-- Cron load relief, round 2 (measured 2026-12-22, last 3 hours).
--
-- Public reads (the /map venue query, city pages) were hitting anon's 3 s
-- statement_timeout while background jobs saturated the instance:
--   health_signal_snapshot_refresh  every 6 min, avg 97 s  -> 70 CPU-min / 3 h
--   catalogue_knowledge_tag_check   every minute, avg 15 s  -> 46 CPU-min / 3 h
--
-- 1. catalogue_knowledge_tag_check -> every 3 minutes. It re-scans every public
--    content type once its last sweep is a day old, and the large types (events,
--    marketplace, news) keep it busy around the clock. A third of the runs means
--    full re-sweeps take ~3 days instead of ~1; new content is still tagged on
--    the next pass of its type.
-- 2. health_signal_snapshot_refresh -> every 10 minutes. Its reader
--    (scripts/check-pipeline-health.mjs) accepts snapshots up to 8 h old; with
--    37 probes each is refreshed every ~6.2 h. The rotation picks the probe by
--    2-minute slot, so a 10-minute step advances 5 slots per run; 37 is prime,
--    so every probe is still visited. A probe whose snapshot is too old is
--    read live by the nightly check, as before.

do $$
begin
  if exists (select 1 from public.admin_automations where slug = 'catalogue_knowledge_tag_check') then
    perform public.cron_reschedule_logged('catalogue_knowledge_tag_check', '*/3 * * * *', 'cron_load_relief_2026_12_r2');
  else
    raise notice 'catalogue_knowledge_tag_check automation absent; nothing rescheduled';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'health_signal_snapshot_refresh') then
    perform public.cron_reschedule_logged('health_signal_snapshot_refresh', '1-59/10 * * * *', 'cron_load_relief_2026_12_r2');
  else
    raise notice 'health_signal_snapshot_refresh automation absent; nothing rescheduled';
  end if;
end
$$;
