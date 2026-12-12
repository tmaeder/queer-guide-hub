-- release_gate_checks_raw(): cheaper dup_integrity arm
--
-- WHY. release_gate_checks() is read by the required "Critical data-quality
-- gates" check (through the hourly gate_snapshots row, falling back to a live
-- call under PostgREST's 8s statement_timeout). The snapshot refresh measured
-- 33,021 ms for it on 2026-12-12. Its dup_integrity arm lives in
-- release_gate_checks_raw() and has the same shape trust_safety_gate_status()
-- had before 99991797011897: one primary-key probe per CHILD row.
--
-- MEASURED ON THE LIVE ARM (EXPLAIN ANALYZE BUFFERS, leaf nodes only):
--   old arm 88,566 blocks; the venues leaf
--     Index Scan venues_pkey  loops=15,597  62,394 blocks
--   new arm 58,662 blocks; the venues leaf
--     Index Scan venues_pkey  loops=9,676   38,705 blocks
-- 15,597 venue rows point at only 9,676 distinct parents, so grouping first
-- probes each parent once. Interleaved timing of the venues arm on the same
-- (CPU-starved) instance, old vs new: 5,147/1,976  3,592/1,450  2,805/1,104 ms.
--
-- WHAT CHANGES, AND ONLY THIS. The four per-table subqueries of the arm are
-- rewritten. Output is unchanged: the same 'venues' / 'events' /
-- 'personalities' / 'news_articles' keys in detail, bigint counts, and the same
-- sum in `failures`.
--
--   Equivalence, row by row. `id` is the primary key, so a pointer has 0 or 1
--   parent. Old predicate: no parent (d.id is null), OR parent whose
--   duplicate_of_id is set. New predicate: NOT EXISTS (parent whose
--   duplicate_of_id IS NULL).
--     no parent                  -> old true,  new true
--     parent, not a duplicate    -> old false, new false
--     parent, itself a duplicate -> old true,  new true
--   Summing the per-parent child counts gives the same count of child rows.
--   Verified on prod by comparing the old function's rows with the patched
--   function's rows in one transaction before this file was written.
--
-- DELIBERATELY NOT DONE.
--   * `SET enable_indexonlyscan = off`, which 99991797011897 put on
--     trust_safety_gate_status(). This function's city_safety_gate_drift arm
--     depends on the covering indexes from 99991792731455, which exist to be
--     read index-only; a function-wide SET would turn them back into the wide
--     heap scans that migration removed.
--   * A self-join of the duplicate rows plus a hash anti join against the
--     parent table. Measured: 66,252 blocks and 9.1s for venues alone, because
--     the planner reads all 120,668 venue ids through venues_pkey index-only
--     with 59,745 heap fetches (stale visibility map).
--   * Dropping the "no parent" half because all four columns carry a validated
--     foreign key. The gate exists to double-check that; FK triggers can be
--     skipped (session_replication_role=replica).
--
-- HOW. The body is PATCHED from pg_get_functiondef(), not restated: the live
-- body is the record, and its own comments say earlier restatements reverted
-- string-surgery fixes (the city_safety_gate_drift cruising term). The splice
-- replaces the text between the arm's subquery opener and its `) dups` alias,
-- each anchor asserted to occur exactly once. No SET clause is added, so the
-- existing proconfig (search_path=public) survives CREATE OR REPLACE because
-- pg_get_functiondef() emits it.
--
-- Guarded by src/lib/__tests__/releaseGateDupIntegrityCost.test.ts.

do $patch$
declare
  v_def      text := pg_get_functiondef('public.release_gate_checks_raw()'::regprocedure);
  v_start_at text := E'  select ''dup_integrity'', ''critical'',\n    sum(cnt)::bigint, jsonb_object_agg(tbl, cnt)\n  from (\n';
  v_end_at   text := E'  ) dups\n';
  v_start    int;
  v_end      int;
  v_new_arm  text := $arm$  select 'dup_integrity', 'critical',
    sum(cnt)::bigint, jsonb_object_agg(tbl, cnt)
  from (
    -- Each distinct parent is probed once. A child row is counted when its
    -- parent is missing or is itself a duplicate, i.e. when no parent with
    -- duplicate_of_id is null exists (id is the primary key).
    select 'venues' tbl, coalesce(sum(g.n), 0)::bigint cnt from (
        select t.duplicate_of_id as d, count(*) as n from public.venues t
        where t.duplicate_of_id is not null group by 1) g
      where not exists (select 1 from public.venues p where p.id = g.d and p.duplicate_of_id is null)
    union all
    select 'events', coalesce(sum(g.n), 0)::bigint from (
        select t.duplicate_of_id as d, count(*) as n from public.events t
        where t.duplicate_of_id is not null group by 1) g
      where not exists (select 1 from public.events p where p.id = g.d and p.duplicate_of_id is null)
    union all
    select 'personalities', coalesce(sum(g.n), 0)::bigint from (
        select t.duplicate_of_id as d, count(*) as n from public.personalities t
        where t.duplicate_of_id is not null group by 1) g
      where not exists (select 1 from public.personalities p where p.id = g.d and p.duplicate_of_id is null)
    union all
    select 'news_articles', coalesce(sum(g.n), 0)::bigint from (
        select t.duplicate_of_id as d, count(*) as n from public.news_articles t
        where t.duplicate_of_id is not null group by 1) g
      where not exists (select 1 from public.news_articles p where p.id = g.d and p.duplicate_of_id is null)
$arm$;
begin
  -- Already patched (a second run, or a rebuild that replays this file after a
  -- later restatement carried the new arm): nothing to splice.
  if position('select t.duplicate_of_id as d, count(*) as n from public.venues t' in v_def) > 0 then
    raise notice 'release_gate_checks_raw dup_integrity arm already patched';
    return;
  end if;

  v_start := position(v_start_at in v_def);
  if v_start = 0 then
    raise exception 'release_gate_checks_raw: dup_integrity start anchor not found';
  end if;
  if position(v_start_at in substr(v_def, v_start + 1)) > 0 then
    raise exception 'release_gate_checks_raw: dup_integrity start anchor occurs more than once';
  end if;
  -- `) dups` is searched for AFTER the start anchor; it must occur once there.
  v_end := position(v_end_at in substr(v_def, v_start));
  if v_end = 0 then
    raise exception 'release_gate_checks_raw: dup_integrity end anchor not found';
  end if;
  if position(v_end_at in substr(v_def, v_start + v_end)) > 0 then
    raise exception 'release_gate_checks_raw: dup_integrity end anchor occurs more than once';
  end if;
  v_end := v_start + v_end - 1;

  execute left(v_def, v_start - 1) || v_new_arm || substr(v_def, v_end);
end
$patch$;

do $verify$
declare
  v_cfg   text[];
  v_src   text;
  v_rows  int;
  v_dup   jsonb;
begin
  select p.proconfig, p.prosrc into v_cfg, v_src
  from pg_proc p where p.oid = 'public.release_gate_checks_raw()'::regprocedure;

  if not ('search_path=public' = any (v_cfg)) then
    raise exception 'P1 failed: search_path=public missing from proconfig %', v_cfg;
  end if;
  if v_cfg is not null and 'enable_indexonlyscan=off' = any (v_cfg) then
    raise exception 'P2 failed: enable_indexonlyscan=off would defeat the covering indexes of 99991792731455';
  end if;
  if position('left join public.venues d on d.id = t.duplicate_of_id' in v_src) > 0 then
    raise exception 'P3 failed: the per-child venues probe is still in the body';
  end if;
  if position('select t.duplicate_of_id as d, count(*) as n from public.venues t' in v_src) = 0 then
    raise exception 'P4 failed: the grouped venues probe is not in the body';
  end if;
  -- The cruising term of city_safety_gate_drift must survive the splice.
  if position('t.category = ''cruising''' in v_src) = 0 then
    raise exception 'P5 failed: city_safety_gate_drift lost its cruising term';
  end if;

  -- The arm still executes and still reports all four tables.
  select detail into v_dup from public.release_gate_checks_raw() where gate = 'dup_integrity';
  if v_dup is null or not (v_dup ?& array['venues', 'events', 'personalities', 'news_articles']) then
    raise exception 'P6 failed: dup_integrity detail is %', v_dup;
  end if;
  select count(*) into v_rows from public.release_gate_checks();
  if v_rows < 10 then
    raise exception 'P7 failed: release_gate_checks() returned only % rows', v_rows;
  end if;
end
$verify$;
