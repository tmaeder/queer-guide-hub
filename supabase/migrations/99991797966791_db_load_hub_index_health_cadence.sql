-- DB load relief, measured 2026-12-22 on a saturated instance.
--
-- 1. /venues crawler hub (functions/_lib/hubLinks.ts) reads 60 venues ordered by
--    quality_score desc nulls last, slug. No index matched, so every request
--    seq-scanned venues and sorted ~39k rows: 2.5-6 s per call, ~78k calls a
--    month (3,249 CPU-minutes). This partial index matches the filter and the
--    order; EXPLAIN with a hypothetical copy (hypopg) gives an index-only scan,
--    cost 2 against 19,500.
--    The predicate deliberately omits `slug is not null`: slug is NOT NULL, so
--    PG17 drops that clause from the query and could then no longer prove a
--    predicate that contains it. With it, the hypothetical index was ignored.
--
-- 2. health_signal_snapshot_refresh ran every 2 minutes, one probe per run, and
--    used ~223 CPU-minutes per 6 hours (about 60% of a core). Its only reader,
--    scripts/check-pipeline-health.mjs, accepts snapshots up to 8 hours old.
--    Every 6 minutes refreshes each of the 37 probes every ~3.7 hours, twice per
--    window. The rotation picks the probe by 2-minute slot, so a 6-minute step
--    advances 3 slots per run; 37 is prime, so every probe is still visited.
--
-- 3. refresh_entity_popularity refreshed mv_entity_popularity every 2 hours
--    (20 s, a concurrent diff over 83k rows). Its only reader is
--    get_recommendations, which uses the score as a ranking prior; venue, city
--    and personality scores rarely change and event scores drift by days. Every
--    6 hours is enough and costs a third.

-- 4. The /map venue query (src/hooks/useViewportPoints.ts) spent 1.2 s of 1.6 s
--    building two full-table bitmaps (duplicate_of_id is null, lat/lng not null)
--    and ANDing them, then still read past anon's 3 s timeout under load. One
--    partial index over exactly those conditions replaces the pair (hypopg
--    estimate 893 against 2,699).
create index if not exists venues_map_points_idx
  on public.venues (latitude, longitude)
  where duplicate_of_id is null and latitude is not null and longitude is not null;

create index if not exists venues_hub_quality_slug_idx
  on public.venues (quality_score desc nulls last, slug) include (name)
  where seo_indexable and not safety_gated and duplicate_of_id is null;

do $$
begin
  if exists (select 1 from public.admin_automations where slug = 'health_signal_snapshot_refresh') then
    perform public.cron_reschedule_logged('health_signal_snapshot_refresh', '1-59/6 * * * *', 'db_load_relief_2026_12');
  else
    raise notice 'health_signal_snapshot_refresh automation absent; nothing rescheduled';
  end if;
end
$$;

do $$
begin
  if exists (select 1 from public.admin_automations where slug = 'refresh_entity_popularity') then
    perform public.cron_reschedule_logged('refresh-entity-popularity', '23 */6 * * *', 'db_load_relief_2026_12');
  else
    raise notice 'refresh_entity_popularity automation absent; nothing rescheduled';
  end if;
end
$$;
