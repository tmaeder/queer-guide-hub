-- trust_safety_gate_status(): cheaper dup_integrity arm + no index-only scans
--
-- WHY. The required CI check "Trust & safety gates" calls this function through
-- PostgREST, as `authenticator`, under an 8s statement_timeout. Measured from
-- pg_stat_statements on 2026-12-11: 2,130 calls, mean 2.4s, max 8.0s, stddev
-- 2.3s, ~62k shared blocks per call. On PR #6477 the call AND the script's one
-- 30s-delayed retry both hit 57014 on a diff that never touched this function.
--
-- MEASURED ON THE LIVE BODY (EXPLAIN ANALYZE BUFFERS, leaf nodes only, because
-- buffers roll up through the plan tree): 98,193 blocks, 10.5s on a CPU-starved
-- instance. ~95,000 of those blocks are the dup_integrity arm, and almost all of
-- that is TWO leaf nodes:
--
--   Index Only Scan venues_pkey         120,667 rows  53,195 blocks  54,149 heap fetches
--   Index Only Scan news_articles_pkey   69,275 rows  21,261 blocks  20,926 heap fetches
--
-- The old arm wrote `NOT EXISTS (parent) OR EXISTS (parent that is itself a
-- duplicate)`, and the planner turned the first half into a HASHED subplan over
-- the WHOLE parent table: it read every venue id to check 15,354 pointers. It
-- read them through an index-only scan, and `venues` has a stale visibility map
-- (pg_class says 13,948 of 14,566 pages all-visible; the scan fetched the heap
-- for 54,149 of 120,667 rows), so the "index-only" scan touched the heap for
-- nearly half the table. Same pathology as tag_hygiene_stats() (99991789807686)
-- and the same fix shape.
--
-- WHAT CHANGES, AND ONLY THIS.
--
-- 1. The dup_integrity arm is rewritten. For each table it groups the
--    duplicate rows by the id they point at (15,354 venue rows point at 9,506
--    distinct parents) and checks each distinct parent ONCE with a primary-key
--    probe, instead of hashing the whole table. Blocks for the arm:
--    95,066 -> 61,157. Wall time on the same instance: venues 5.4s -> ~3s.
--
--    Equivalence, row by row. `id` is the primary key, so a pointer has 0 or 1
--    parent. Old predicate: no parent, OR parent whose duplicate_of_id is set.
--    New predicate: NOT EXISTS (parent whose duplicate_of_id IS NULL).
--      no parent                 -> old true,  new true
--      parent, not a duplicate   -> old false, new false
--      parent, itself a duplicate-> old true,  new true
--    Summing the per-parent child counts gives the same count of child rows.
--    Verified on prod by evaluating the old function and the new body in ONE
--    statement (one snapshot) before this file was written.
--
--    Two alternatives were measured and rejected. (a) One seq scan of `venues`
--    into a materialized CTE and a hash anti join: 14,566 blocks instead of
--    45,567, but it processes all 120,667 rows twice and was SLOWER on this
--    instance (4.1-4.9s vs 2.8-3.4s) — the cost here is per tuple, not per
--    block. (b) Dropping the "no parent" half because all four columns carry a
--    validated foreign key: cheapest (~1.7s), but it would make the gate trust
--    the constraint it exists to double-check (FK triggers can be disabled, and
--    session_replication_role=replica skips them). Not done.
--
-- 2. `SET enable_indexonlyscan = off` on the function. Every arm is a count or
--    a primary-key probe; none benefits from an index-only scan, and each one is
--    a latent heap-fetch storm whenever autovacuum lags on these tables. A
--    migration cannot fix the visibility map; it can stop the function relying
--    on it.
--
-- HOW. The body is PATCHED from pg_get_functiondef(), not restated: the live
-- body is the record (99991789842467 rewrote it in place), and restating it from
-- a migration file is how a later file silently reverts an earlier one. The
-- splice replaces the text between the arm's SELECT and its detail literal,
-- each anchor asserted to occur exactly once. CREATE OR REPLACE resets
-- proconfig to what the statement declares, so the SET is applied AFTER it.
--
-- Not touched: release_gate_checks() carries its own dup_integrity arm and is a
-- separate function.
--
-- Guarded by src/lib/__tests__/trustSafetyGateStatusCost.test.ts.

do $patch$
declare
  v_def      text := pg_get_functiondef('public.trust_safety_gate_status()'::regprocedure);
  v_start_at text := E'  SELECT ''dup_integrity'', ''critical'', (';
  v_end_at   text := '''dangling or chained duplicate_of_id pointers (venues/events/people/news)''';
  v_start    int;
  v_end      int;
  v_new_arm  text := $arm$  SELECT 'dup_integrity', 'critical', (
      -- Each distinct parent is probed once. A child row is counted when its
      -- parent is missing or is itself a duplicate, i.e. when no parent with
      -- duplicate_of_id IS NULL exists (id is the primary key).
      (SELECT coalesce(sum(g.n), 0) FROM (
          SELECT v.duplicate_of_id AS d, count(*) AS n FROM venues v
          WHERE v.duplicate_of_id IS NOT NULL GROUP BY 1) g
        WHERE NOT EXISTS (SELECT 1 FROM venues p WHERE p.id = g.d AND p.duplicate_of_id IS NULL))
    + (SELECT coalesce(sum(g.n), 0) FROM (
          SELECT e.duplicate_of_id AS d, count(*) AS n FROM events e
          WHERE e.duplicate_of_id IS NOT NULL GROUP BY 1) g
        WHERE NOT EXISTS (SELECT 1 FROM events p WHERE p.id = g.d AND p.duplicate_of_id IS NULL))
    + (SELECT coalesce(sum(g.n), 0) FROM (
          SELECT x.duplicate_of_id AS d, count(*) AS n FROM personalities x
          WHERE x.duplicate_of_id IS NOT NULL GROUP BY 1) g
        WHERE NOT EXISTS (SELECT 1 FROM personalities p WHERE p.id = g.d AND p.duplicate_of_id IS NULL))
    + (SELECT coalesce(sum(g.n), 0) FROM (
          SELECT n.duplicate_of_id AS d, count(*) AS n FROM news_articles n
          WHERE n.duplicate_of_id IS NOT NULL GROUP BY 1) g
        WHERE NOT EXISTS (SELECT 1 FROM news_articles p WHERE p.id = g.d AND p.duplicate_of_id IS NULL))
    )::bigint,
    $arm$;
begin
  -- Already patched (a rebuild that replays this file after a later restate,
  -- or a second run): nothing to splice.
  if position('SELECT v.duplicate_of_id AS d, count(*) AS n FROM venues v' in v_def) > 0 then
    raise notice 'trust_safety_gate_status dup_integrity arm already patched';
    return;
  end if;

  v_start := position(v_start_at in v_def);
  v_end   := position(v_end_at in v_def);
  if v_start = 0 or v_end = 0 or v_end < v_start then
    raise exception 'trust_safety_gate_status: dup_integrity anchors not found (start %, end %)', v_start, v_end;
  end if;
  if position(v_start_at in substr(v_def, v_start + 1)) > 0
     or position(v_end_at in substr(v_def, v_end + 1)) > 0 then
    raise exception 'trust_safety_gate_status: a dup_integrity anchor occurs more than once';
  end if;

  execute left(v_def, v_start - 1) || v_new_arm || substr(v_def, v_end);
end
$patch$;

alter function public.trust_safety_gate_status() set enable_indexonlyscan = off;

do $verify$
declare
  v_cfg   text[];
  v_src   text;
  v_rows  int;
  v_gates text[];
begin
  select p.proconfig, p.prosrc into v_cfg, v_src
  from pg_proc p where p.oid = 'public.trust_safety_gate_status()'::regprocedure;

  if not ('enable_indexonlyscan=off' = any (v_cfg)) then
    raise exception 'P1 failed: enable_indexonlyscan=off missing from proconfig %', v_cfg;
  end if;
  if not ('search_path=public' = any (v_cfg)) then
    raise exception 'P2 failed: search_path=public missing from proconfig %', v_cfg;
  end if;
  if position('NOT EXISTS (SELECT 1 FROM venues p WHERE p.id = v.duplicate_of_id)' in v_src) > 0 then
    raise exception 'P3 failed: the whole-table parent hash for venues is still in the body';
  end if;
  if position('SELECT v.duplicate_of_id AS d, count(*) AS n FROM venues v' in v_src) = 0 then
    raise exception 'P4 failed: the grouped venues probe is not in the body';
  end if;

  -- The function still executes and still answers every gate.
  select count(*), array_agg(gate order by gate) into v_rows, v_gates
  from public.trust_safety_gate_status();
  if v_rows <> 7 or not (v_gates @> array['dup_integrity', 'hotline_unverified',
      'person_outing_guard', 'crim_consistency', 'country_rights_unaccounted',
      'hotline_unreachable', 'hotline_link_broken']) then
    raise exception 'P5 failed: expected the 7 gates, got % rows: %', v_rows, v_gates;
  end if;
end
$verify$;
