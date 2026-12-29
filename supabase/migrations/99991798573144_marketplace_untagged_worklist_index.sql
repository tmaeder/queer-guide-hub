-- marketplace_due_for_tagging tier 1 times out under load.
--
-- marketplace_tag_backfill failed 4 of 20 runs between 2026-12-27 and
-- 2026-12-29 with "canceling statement due to statement timeout" (PostgREST's
-- 8 s limit) on its work-list RPC. Tier 1 walks marketplace_listings_updated_at_idx
-- across all 77k listings and filters out ~21.5k rows to find 150 untagged
-- active ones: 29,001 shared blocks warm, which a cold or contended call cannot
-- read inside 8 s.
--
-- A partial index on exactly tier 1's predicate (status='active' and
-- tagged_at is null, ~26k rows) in tier 1's sort order makes the scan stop
-- after ~166 rows (measured on prod 2026-12-29). Tier 2 has the same predicate
-- and sort, so it uses the index too.
-- ponytail: tiers 3/4 (tagged rows, ordered by tagged_at) are reached only
-- when tiers 1/2 are empty; give them their own partial index if they ever
-- time out.
--
-- A plain CREATE INDEX blocks writes to marketplace_listings while it builds
-- (seconds at this size). Retried under a short lock_timeout so a busy minute
-- cannot abort db push for the whole repo.

do $build$
declare
  v_try int := 0;
begin
  loop
    begin
      set local lock_timeout = '3s';
      create index if not exists marketplace_listings_untagged_worklist_idx
        on public.marketplace_listings (updated_at, id)
        where status = 'active' and tagged_at is null;
      exit;
    exception when lock_not_available then
      v_try := v_try + 1;
      if v_try >= 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$build$;

do $verify$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'marketplace_listings_untagged_worklist_idx'
      and indexdef like '%(updated_at, id)%'
      and indexdef like '%tagged_at IS NULL%'
  ) then
    raise exception 'marketplace_listings_untagged_worklist_idx missing or wrong shape';
  end if;
end
$verify$;
