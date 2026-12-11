-- trust_safety_gate_status(): serve the required CI gate from gate_snapshots
--
-- WHY. The required check "Trust & safety gates" calls this function through
-- PostgREST with the service-role key. PostgREST switches to `service_role`,
-- whose rolconfig pins statement_timeout = 8s (`authenticator` itself is 30s,
-- read from pg_roles on 2026-12-11; the 8s is the role the call runs as). On
-- 2026-12-11 it failed with 57014 on the call AND on its 30s-delayed retry, on
-- main and on 17 of 25 PR runs in ~70 minutes.
--
-- MEASURED ON PROD, 2026-12-11 ~20:40 UTC.
--
--   CPU baseline: `select count(*) from generate_series(1, 1000000)` took
--   6,056 ms. That is normally well under 100 ms, so every buffer hit is
--   currently ~50-100x its usual cost. A concurrent bulk dedup cleanup was
--   running on venues and events (the tables this function reads).
--
--   Live body, interleaved with the patched body below in one DO block:
--     old (live, unpatched)       8,536 / 7,469 / 7,580 ms
--     new (99991797011897 arm,    3,835 / 3,313 / 2,891 ms
--          enable_indexonlyscan off)
--   Old vs new evaluated in ONE statement (one snapshot): 7 rows, 0 mismatches
--   (person_outing_guard 298/298, hotline_unreachable 2/2, all others 0/0).
--
--   The dup_integrity arm is 7.8s of the live 8.1s; the other six arms are
--   ~0.3s together. Leaf nodes of the live arm: venues_pkey index-only scan
--   120,668 rows / 55,961 blocks / 57,102 heap fetches, events_pkey 93,853 rows
--   / 15,332 blocks. The visibility map is stale where the dedup work writes.
--
-- WHAT THIS FILE DOES AND DOES NOT DO.
--
--   The cheaper arm already exists: 99991797011897 (#6488) groups pointers by
--   parent and probes each parent once, and sets enable_indexonlyscan = off. It
--   is merged but NOT applied: `db push` on main has been skipped since
--   remote-only migrations (20261211192605 onward, a concurrent session's
--   duplicate_* work) appeared in prod's history. It applies, before this file,
--   as soon as that drift is recovered. It is not restated here.
--
--   Three formulations of the venues arm were measured on the same instance in
--   one DO block, all returning the same count: the 011897 shape 871 ms; a hash
--   of the duplicate subset plus index-only existence probes 5,611 ms; one seq
--   scan into a materialized CTE with a hash anti join 3,209 ms. The 011897
--   shape is the cheapest. Its floor is ~45k block touches for venues (read the
--   15.6k duplicate rows, probe ~9.7k distinct parents at ~4 blocks each), and
--   at today's per-block cost that floor is ~3s. No SQL rewrite that keeps the
--   gate's meaning gets it "well under" 8s while the instance is this loaded.
--
--   So this file takes the gate off the 8s path instead, the same way
--   release_gate_checks, tag_hygiene_stats, event_quality_gate_checks and
--   personality_quality_gate_checks already are: refresh_gate_snapshots()
--   (cron gate_snapshots_refresh, hourly, 240s budget, measured 65-80s per run)
--   computes it into gate_snapshots, and scripts/check-trust-safety-gates.mjs
--   reads that row first. readGateSnapshot() returns null (and the script calls
--   the function live, as before) when the row is missing, older than 90
--   minutes, or its last refresh failed, so a snapshot can only make the gate
--   faster, never laxer. The gate's rows are unchanged; they are computed by the
--   same function, at most 90 minutes earlier.
--
-- HOW. refresh_gate_snapshots() is PATCHED from pg_get_functiondef(), not
-- restated: the RPC list gains one entry, the anchor is asserted to occur
-- exactly once, and the per-RPC exception handler already isolates a failure
-- of this function from the four others. The row is then seeded once so the
-- gate does not wait up to an hour for the first cron run; the seed executes
-- trust_safety_gate_status(), which is the postcondition that the function
-- still runs and returns all seven gates.
--
-- Guarded by src/lib/__tests__/trustSafetyGateSnapshot.test.ts.

do $patch$
declare
  v_def    text := pg_get_functiondef('public.refresh_gate_snapshots()'::regprocedure);
  v_anchor text := E'    ''tag_hygiene_stats''\n  ] loop';
  v_new    text := E'    ''tag_hygiene_stats'',\n    ''trust_safety_gate_status''\n  ] loop';
  v_at     int;
begin
  if position('''trust_safety_gate_status''' in v_def) > 0 then
    raise notice 'refresh_gate_snapshots already covers trust_safety_gate_status';
    return;
  end if;

  v_at := position(v_anchor in v_def);
  if v_at = 0 then
    raise exception 'refresh_gate_snapshots: RPC-list anchor not found';
  end if;
  if position(v_anchor in substr(v_def, v_at + 1)) > 0 then
    raise exception 'refresh_gate_snapshots: RPC-list anchor occurs more than once';
  end if;

  execute replace(v_def, v_anchor, v_new);
end
$patch$;

-- Seed the row now. Same shape as the refresh's generic branch.
do $seed$
declare
  v_t0  timestamptz := clock_timestamp();
  v_res jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_res
  from public.trust_safety_gate_status() x;

  insert into public.gate_snapshots as g
         (rpc, result, computed_at, duration_ms, last_attempt_at, last_error)
  values ('trust_safety_gate_status', v_res, now(),
          round(extract(epoch from clock_timestamp() - v_t0) * 1000)::int, now(), null)
  on conflict (rpc) do update
     set result = excluded.result, computed_at = excluded.computed_at,
         duration_ms = excluded.duration_ms, last_attempt_at = excluded.last_attempt_at,
         last_error = null;
end
$seed$;

do $verify$
declare
  v_def   text := pg_get_functiondef('public.refresh_gate_snapshots()'::regprocedure);
  v_cfg   text[];
  v_res   jsonb;
  v_gates text[];
begin
  -- P1: the refresh covers the new RPC and still covers the four it had.
  if position('''trust_safety_gate_status''' in v_def) = 0 then
    raise exception 'P1 failed: refresh_gate_snapshots does not list trust_safety_gate_status';
  end if;
  if position('''release_gate_checks''' in v_def) = 0
     or position('''personality_quality_gate_checks''' in v_def) = 0
     or position('''event_quality_gate_checks''' in v_def) = 0
     or position('''tag_hygiene_stats''' in v_def) = 0 then
    raise exception 'P1 failed: the patch dropped an RPC from refresh_gate_snapshots';
  end if;

  -- P2: CREATE OR REPLACE resets proconfig to what the statement declares;
  -- pg_get_functiondef carries the SET, so it must have survived.
  select p.proconfig into v_cfg
  from pg_proc p where p.oid = 'public.refresh_gate_snapshots()'::regprocedure;
  if not ('search_path=""' = any (v_cfg)) then
    raise exception 'P2 failed: refresh_gate_snapshots lost search_path: %', v_cfg;
  end if;

  -- P3: the seeded snapshot is the function's own answer: an array of all
  -- seven gates, in the shape readGateSnapshot() accepts.
  select result into v_res from public.gate_snapshots
  where rpc = 'trust_safety_gate_status' and last_error is null;
  if v_res is null or jsonb_typeof(v_res) <> 'array' then
    raise exception 'P3 failed: no usable trust_safety_gate_status snapshot';
  end if;
  select array_agg(e->>'gate' order by e->>'gate') into v_gates
  from jsonb_array_elements(v_res) e;
  if v_gates is distinct from array['country_rights_unaccounted', 'crim_consistency',
      'dup_integrity', 'hotline_link_broken', 'hotline_unreachable',
      'hotline_unverified', 'person_outing_guard'] then
    raise exception 'P3 failed: expected the 7 gates, got %', v_gates;
  end if;
  if exists (select 1 from jsonb_array_elements(v_res) e
             where jsonb_typeof(e->'failing') <> 'number'
                or e->>'severity' not in ('critical', 'high')) then
    raise exception 'P3 failed: a snapshot row lacks a numeric failing or a known severity';
  end if;
end
$verify$;
