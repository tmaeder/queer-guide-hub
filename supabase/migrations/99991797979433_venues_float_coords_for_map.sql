-- MAINTENANCE WINDOW MIGRATION. Merge only during the window in the PR runbook.
--
-- venues.lat_f / lng_f: double-precision copies of latitude / longitude for the
-- /map viewport query.
--
-- Why: venues has row-level security, and Postgres applies a user filter before
-- the policy checks (and can use it as an index condition) only when its
-- operator is LEAKPROOF. numeric comparisons and the numeric -> float8 cast are
-- not, and this role cannot mark them, so a map viewport filter on the numeric
-- columns reads every candidate venue (~42k signed out, ~94k signed in) and
-- filters afterwards: a Zurich-sized view took 5.1 s signed out and 6.5 s+
-- signed in (8 s timeout hit) on 2026-12-22. float8 comparisons are leakproof;
-- verified with a hypothetical index on organizations' double-precision
-- coordinates, where the same bbox became an Index Cond under RLS.
--
-- Cost: ADD COLUMN ... STORED rewrites venues (131 MB) and rebuilds all 61
-- indexes (362 MB) under ACCESS EXCLUSIVE, blocking venue reads and writes for
-- the duration. A trigger-maintained column was measured and rejected: one
-- 500-row UPDATE ran over 100 s because every venue trigger fires, so a backfill
-- of 122k rows would take hours.
--
-- The lock is taken with short retries so the migration never queues readers
-- behind a long-running job; pause the venue-heavy crons first (runbook).

-- The global statement_timeout is 120 s, too short for a 61-index rebuild.
-- Session-level on purpose: db push ignores SET LOCAL outside a transaction
-- block, and a timeout set inside the DO would not cover the DO itself.
select set_config('statement_timeout', '20min', false);

do $$
declare
  attempt int;
begin
  for attempt in 1..90 loop
    begin
      perform set_config('lock_timeout', '2s', true);
      alter table public.venues
        add column if not exists lat_f double precision generated always as (latitude::double precision) stored,
        add column if not exists lng_f double precision generated always as (longitude::double precision) stored;
      exit;
    exception when lock_not_available then
      if attempt = 90 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
  perform set_config('lock_timeout', '0', true);

  -- The viewport query is fixed-order free, so a plain (lat, lng) btree with
  -- the map's own conditions as predicate is enough. The public variant serves
  -- signed-out visitors, whose query adds safety_gated = false.
  create index if not exists venues_map_points_f_idx
    on public.venues (lat_f, lng_f)
    where duplicate_of_id is null and lat_f is not null and lng_f is not null;
  create index if not exists venues_map_points_public_f_idx
    on public.venues (lat_f, lng_f)
    where duplicate_of_id is null and not safety_gated and lat_f is not null and lng_f is not null;
end
$$;

do $verify$
begin
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'venues'
        and column_name in ('lat_f', 'lng_f') and data_type = 'double precision'
        and is_generated = 'ALWAYS') <> 2 then
    raise exception 'venues.lat_f / lng_f missing or not generated double precision';
  end if;
  if exists (select 1 from public.venues
             where latitude is not null and lat_f is distinct from latitude::double precision limit 1) then
    raise exception 'venues.lat_f does not match latitude';
  end if;
end
$verify$;

select set_config('statement_timeout', '120s', false);
