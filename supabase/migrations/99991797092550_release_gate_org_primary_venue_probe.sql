-- release_gate_checks_raw(): probe each organization's primary venue by key
--
-- WHY. release_gate_checks() is read by the required "Critical data-quality
-- gates" check through the hourly gate_snapshots row, which measured 26,178 ms
-- for it at 15:33 UTC on 2026-12-12. EXPLAIN ANALYZE of the live body put
-- 13.9 s of that in city_safety_gate_drift, and 5.1 s of the arm in its
-- `organizations` subquery.
--
-- The cause is the primary-venue term:
--
--   or exists (select 1 from public.venues pv
--               left join public.venues ps on ps.id = pv.duplicate_of_id
--               where pv.id = t.primary_venue_id and (...))
--
-- An EXISTS can be planned as a hashed SubPlan, and here it is: the planner
-- builds the full set of gated venues by hash-joining all 120,668 venues
-- against themselves (two seq scans, 29,132 blocks, 3.5 s) to answer a
-- question about 9,763 organizations, 4,771 of which have a primary venue.
--
-- WHAT CHANGES, AND ONLY THIS. That EXISTS becomes a correlated scalar
-- subquery. A scalar subquery that references the outer row cannot be hashed,
-- so it runs once per organization as two venues_pkey lookups.
--
--   Equivalence. venues.id is the primary key, so `pv.id = t.primary_venue_id`
--   matches 0 or 1 row, and the left join to its parent by primary key adds
--   0 or 1. The subquery therefore returns at most one row.
--     no venue              -> EXISTS false; scalar NULL, coalesced to false
--     venue, condition true -> EXISTS true;  scalar true
--     venue, condition false-> EXISTS false; scalar false
--   Every operand of the condition is an `is null` / `is true` test, so it is
--   never NULL itself. The verify block below compares the old expression with
--   the patched function's result in one statement, so both see one snapshot.
--
-- MEASURED ON PROD (the organizations subquery on its own, old then new,
-- twice, same session, 2026-12-12 ~16:10 UTC under load):
--   old 8,832 / 7,740 ms   38,032 / 38,007 blocks
--   new 3,322 / 1,893 ms   33,703 / 33,703 blocks; count 0 both ways
-- The new plan's venue part is Index Scan venues_pkey loops=9,365 (19,012
-- blocks) plus the parent probe loops=4,753 (5,816 blocks). Most remaining
-- blocks are the geo_places city list and the organizations cover index,
-- which this file does not touch.
--
-- DELIBERATELY NOT DONE.
--   * `SET enable_indexonlyscan = off`: the venues subquery of this arm reads
--     release_gate_venues_geography_cover_idx index-only and currently pays
--     heap fetches for a stale visibility map, but the covering indexes of
--     99991792731455 exist to be read index-only; that trade-off is its own
--     measurement.
--   * Rewriting the venues, events, hotels or guides subqueries.
--
-- HOW. Patched from pg_get_functiondef(), not restated, for the same reason as
-- 99991797083457: the live body is the record, and its own comments say full
-- restatements have reverted string-surgery fixes. The EXISTS text is asserted
-- to occur exactly once. No SET clause is added, so proconfig
-- (search_path=public) survives the CREATE OR REPLACE.
--
-- Guarded by src/lib/__tests__/releaseGateOrgPrimaryVenueProbe.test.ts.

do $patch$
declare
  v_def text := pg_get_functiondef('public.release_gate_checks_raw()'::regprocedure);
  v_old text := E'              or exists (select 1 from public.venues pv\n'
             || E'                          left join public.venues ps on ps.id = pv.duplicate_of_id\n'
             || E'                          where pv.id = t.primary_venue_id\n'
             || E'                            and ((pv.duplicate_of_id is null and pv.safety_gated is true)\n'
             || E'                                 or ps.safety_gated is true)), false)\n';
  v_new text := E'              or coalesce((select (pv.duplicate_of_id is null and pv.safety_gated is true)\n'
             || E'                                     or ps.safety_gated is true\n'
             || E'                            from public.venues pv\n'
             || E'                            left join public.venues ps on ps.id = pv.duplicate_of_id\n'
             || E'                           where pv.id = t.primary_venue_id), false), false)\n';
  v_pos int;
begin
  -- Already patched (a second run, or a rebuild that replays this file after a
  -- later restatement carried the new term): nothing to splice.
  if position('or coalesce((select (pv.duplicate_of_id is null and pv.safety_gated is true)' in v_def) > 0 then
    raise notice 'release_gate_checks_raw organizations primary-venue term already patched';
    return;
  end if;

  v_pos := position(v_old in v_def);
  if v_pos = 0 then
    raise exception 'release_gate_checks_raw: organizations primary-venue EXISTS not found';
  end if;
  if position(v_old in substr(v_def, v_pos + 1)) > 0 then
    raise exception 'release_gate_checks_raw: organizations primary-venue EXISTS occurs more than once';
  end if;

  execute left(v_def, v_pos - 1) || v_new || substr(v_def, v_pos + length(v_old));
end
$patch$;

do $verify$
declare
  v_cfg     text[];
  v_src     text;
  v_new_cnt bigint;
  v_old_cnt bigint;
begin
  select p.proconfig, p.prosrc into v_cfg, v_src
  from pg_proc p where p.oid = 'public.release_gate_checks_raw()'::regprocedure;

  if not ('search_path=public' = any (v_cfg)) then
    raise exception 'P1 failed: search_path=public missing from proconfig %', v_cfg;
  end if;
  if v_cfg is not null and 'enable_indexonlyscan=off' = any (v_cfg) then
    raise exception 'P2 failed: enable_indexonlyscan=off would defeat the covering indexes of 99991792731455';
  end if;
  if position('or exists (select 1 from public.venues pv' in v_src) > 0 then
    raise exception 'P3 failed: the hashable EXISTS is still in the body';
  end if;
  if position('or coalesce((select (pv.duplicate_of_id is null and pv.safety_gated is true)' in v_src) = 0 then
    raise exception 'P4 failed: the per-organization primary-venue probe is not in the body';
  end if;
  -- Terms of city_safety_gate_drift and dup_integrity that must survive.
  if position('t.category = ''cruising''' in v_src) = 0 then
    raise exception 'P5 failed: city_safety_gate_drift lost its cruising term';
  end if;
  if position('select t.duplicate_of_id as d, count(*) as n from public.venues t' in v_src) = 0 then
    raise exception 'P6 failed: dup_integrity lost the grouped probe of 99991797083457';
  end if;

  -- P7: the patched function and the old expression agree, in one statement.
  select
    (select (r.detail->>'organizations')::bigint
       from public.release_gate_checks_raw() r where r.gate = 'city_safety_gate_drift'),
    (with hr as (
       select cp.place_id as country_id from public.geo_country_profiles cp
        where (cp.lgbti_criminalization->>'legal') = 'false'
           or lower(coalesce(cp.lgbti_criminalization->>'death_penalty','')) = 'yes'),
     cc as (select gp.id, gp.country_id from public.geo_places gp where gp.place_type = 'city')
     select count(*) from public.organizations t
       left join cc on cc.id = t.city_id
      where coalesce(t.safety_gated, false)
            is distinct from coalesce(
              (coalesce(t.country_id, cc.country_id) in (select country_id from hr))
              or exists (select 1 from public.venues pv
                          left join public.venues ps on ps.id = pv.duplicate_of_id
                          where pv.id = t.primary_venue_id
                            and ((pv.duplicate_of_id is null and pv.safety_gated is true)
                                 or ps.safety_gated is true)), false))
    into v_new_cnt, v_old_cnt;

  if v_new_cnt is null then
    raise exception 'P7 failed: city_safety_gate_drift has no organizations count';
  end if;
  if v_new_cnt is distinct from v_old_cnt then
    raise exception 'P7 failed: organizations drift is % with the patch, % with the old EXISTS', v_new_cnt, v_old_cnt;
  end if;
end
$verify$;
