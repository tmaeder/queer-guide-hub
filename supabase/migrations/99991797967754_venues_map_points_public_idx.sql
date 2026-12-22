-- Signed-out /map venue query: index over public venues only.
--
-- After venues_map_points_idx (99991797966791) the anon world-view request took
-- 1.2 s, 850 ms of it reading all ~94k entries of that index into a bitmap; RLS
-- then discards the ~half that are safety_gated. The client now adds
-- safety_gated = false for signed-out visitors (no result change: RLS already
-- hides those rows from anon), which lets Postgres use this smaller index
-- (~38k entries; hypopg estimate 462 against 893). Signed-in users keep the
-- general index.
create index if not exists venues_map_points_public_idx
  on public.venues (latitude, longitude)
  where duplicate_of_id is null and not safety_gated
    and latitude is not null and longitude is not null;
