-- venue-url-checker's work list needs an index.
--
-- The selector (website/booking_url present, not a duplicate, unchecked or
-- checked >30 days ago, ORDER BY url_checked_at NULLS FIRST LIMIT 500) was a
-- parallel seq scan over every venue: 3.9 s warm, measured 2026-12-23, and
-- over PostgREST's 8 s statement_timeout under load — the cron alternated
-- "nothing to check" (~8 s) with HTTP 500 (19:40, 20:40). The partial index
-- serves the ORDER BY directly, so the scan stops after `limit` due rows or
-- at the first fresh one.
--
-- CREATE INDEX on venues needs a SHARE lock and venues has continuous
-- writers; a 5 s lock_timeout dry run already failed once. A failed migration
-- aborts db push for the whole repo, so a lock timeout here is caught and
-- reported instead of raised: the index is then built CONCURRENTLY out of band
-- (same name and definition), which this file's IF NOT EXISTS makes a no-op.

do $idx$
begin
  set local lock_timeout = '5s';
  create index if not exists venues_url_check_due_idx
    on public.venues (url_checked_at asc nulls first)
    where duplicate_of_id is null
      and (website is not null or booking_url is not null);
exception when lock_not_available then
  raise notice 'venues_url_check_due_idx: lock not available; build it CONCURRENTLY out of band';
end
$idx$;
