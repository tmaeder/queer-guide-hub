-- content_identity_cache: vacuum it often enough to keep its visibility map usable.
--
-- `content_dedup_health` has failed on `canceling statement due to statement
-- timeout` every run since 2026-12-13 -- 238 reported occurrences, still
-- failing. The timeout lands on check_content_dedup_health() line 13, the
-- venues arm of the "rows with no identity cache record" anti-join.
--
-- THE PLAN IS NOT THE PROBLEM. It is a Parallel Hash Anti Join feeding from a
-- Parallel Index Only Scan on content_identity_cache_pkey (entity_type,
-- entity_id) -- exactly the index that probe wants, total cost 46k. What makes
-- it blow the 120 s cron ceiling is that the "Index Only" scan is not
-- index-only:
--
--     Parallel Index Only Scan using content_identity_cache_pkey
--       Index Cond: (entity_type = 'venue')
--       Heap Fetches: 63837            <-- for 102,786 rows returned
--       Buffers: shared hit=12322 read=10205
--
-- All 10,205 of the query's disk reads come from that one leaf node (buffers
-- roll up through the plan tree, so this is attributed on a leaf, where it is
-- valid).
--
-- NO WALL TIME IS QUOTED HERE ON PURPOSE. A draft of this header said "18 s
-- warm"; an A/B/A control retracted it -- 18,008 ms / 11,675 ms / 7,041 ms,
-- where the two IDENTICAL-setting runs differ 2.6x purely from cache warming
-- (read 10,205 -> 511). On this shared instance any timing measured minutes
-- apart measures the instance. Heap Fetches, relallvisible and the threshold
-- arithmetic below are load-independent; that is what this fix rests on.
--
-- The cause is in pg_class, not pg_stat_user_tables:
--
--     relpages 29298, relallvisible 7917  -> 27.0% all-visible
--     n_dead_tup 37543, last autovacuum 2026-12-11 (10.5 days)
--
-- Every other hot table on this instance sits at 77-95% all-visible. This one
-- is at 27%, so ~62% of index entries must visit the heap in random order.
--
-- WHY AUTOVACUUM NEVER FIRES, which is the actual root cause: the trigger is
-- threshold + scale_factor * live_tuples = 50 + 0.2 * 199,147 = 39,879 dead
-- tuples. The table sits at 37,543 -- 2,334 BELOW it, and has since 12-11.
-- It is not a stalled autovacuum (15 historical runs, and it is not over the
-- threshold, so there is nothing to stall on): as the table grew to ~199k rows
-- the 20% threshold outgrew the write rate of ~3.5k dead tuples/day, so the
-- table entered a regime where it takes 11+ days to qualify -- and the
-- visibility map decays for all 11 of them. The timeouts starting two days
-- after the last vacuum is the same fact seen from the other end.
--
-- 34,051 of the 43,126 updates since that vacuum were non-HOT, and inserts
-- leave pages non-all-visible too, so the insert trigger (same 0.2 factor,
-- same ~39,879) is parked in the same place. Both are lowered.
--
-- 0.02 puts the trigger at ~4,033, i.e. roughly daily at the measured write
-- rate, bounding VM decay to ~4k dirty pages of 29,298 (~86% all-visible)
-- instead of 27%. 0.05 was considered and rejected: a single update dirties a
-- whole page, so ~10k updates between vacuums can leave ~34% of pages
-- non-all-visible, which is where the table already is.
--
-- This is the FOURTH stale-VM index-only thrash recorded on this instance
-- (tag_hygiene_stats, ev_assign, uta_rollup). The previous three were fixed
-- per-call-site with `SET enable_indexonlyscan TO 'off'` on the function,
-- because "a migration cannot fix the visibility map". A migration cannot run
-- VACUUM, but it CAN change when autovacuum decides to -- which fixes every
-- reader of this 362 MB table rather than one function, and costs no disk.
-- No function body is touched here.
--
-- Takes SHARE UPDATE EXCLUSIVE, which does not block reads or writes.

alter table api_private.content_identity_cache set (
  autovacuum_vacuum_scale_factor        = 0.02,
  autovacuum_analyze_scale_factor       = 0.02,
  autovacuum_vacuum_insert_scale_factor = 0.02
);

do $verify$
declare
  v_opts text[];
  v_live bigint;
  v_fires_at numeric;
  v_key text;
begin
  select reloptions into v_opts
    from pg_class where oid = 'api_private.content_identity_cache'::regclass;

  -- P1: all three settings are actually on the table. A SET naming a misspelled
  -- storage parameter raises on its own, but nothing proves the three landed
  -- together, so assert per key rather than trusting the statement.
  if v_opts is null then
    raise exception 'P1 failed: content_identity_cache carries no reloptions';
  end if;
  foreach v_key in array array[
    'autovacuum_vacuum_scale_factor=0.02',
    'autovacuum_analyze_scale_factor=0.02',
    'autovacuum_vacuum_insert_scale_factor=0.02'
  ] loop
    if not (v_key = any(v_opts)) then
      raise exception 'P1 failed: % missing, reloptions are %', v_key, v_opts;
    end if;
  end loop;

  -- P2: the new trigger must already sit BELOW the table's current dead-tuple
  -- count, or nothing is vacuumed until another 2,334 tuples die. That is the
  -- whole point of the migration, so it is reported rather than assumed.
  select coalesce(n_live_tup, 0), coalesce(n_dead_tup, 0)
    into v_live, v_fires_at
    from pg_stat_all_tables
   where relid = 'api_private.content_identity_cache'::regclass;
  raise notice 'content_identity_cache: live=% dead=% new trigger=~%',
    v_live, v_fires_at,
    round(current_setting('autovacuum_vacuum_threshold')::bigint + 0.02 * v_live);

  -- P3: the index this fix exists to keep index-only must still be there.
  -- Without it the anti-join has no fast probe and the visibility map is moot.
  if not exists (
    select 1 from pg_indexes
     where schemaname = 'api_private'
       and tablename  = 'content_identity_cache'
       and indexname  = 'content_identity_cache_pkey'
  ) then
    raise exception 'P3 failed: content_identity_cache_pkey is gone';
  end if;
end
$verify$;
