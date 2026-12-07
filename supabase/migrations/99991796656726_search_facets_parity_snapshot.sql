-- search_facets / search_hybrid parity: move the probe off the PostgREST path.
--
-- WHY. `Trust & Safety Gates` has failed on main every day since 2026-12-04
-- (4/4 runs) at scripts/check-search-facets-parity.mjs, always with 57014 on the
-- FIRST probe. It is not contention and not a divergence. Measured on prod
-- 2026-12-07:
--
--   search_hybrid('berghain', <vector>, ...)   10,696 ms   -- ALONE, over the 8 s wall
--   search_hybrid('berghain', null, ...)        3,905 ms   -- keyword arm only
--   all four probes, one pass                  ~54,000 ms
--   live user search (24,852 calls)    mean 707 ms, max 7,994 ms
--
-- search_documents has grown from the 118,834 rows the gate's header measured to
-- 230,712. One search call now exceeds the whole 8 s statement_timeout that
-- PostgREST's `authenticator` role pins, so the per-probe split of 20270601114237
-- has run out of road: you cannot divide a single function call across two
-- statements. Live search is healthy (707 ms mean) — the gate's probe is the
-- deliberately maximal case, with no filter and a full `total` count.
--
-- WHAT THIS DOES NOT DO. It does not raise statement_timeout, does not retry,
-- does not drop a probe, and does not touch search_hybrid or search_facets
-- (which this repo has already broken twice by rewriting: 20260713100710, see
-- 20260810170000). Narrowing the probe queries was considered and rejected: that
-- changes what the gate PROVES, which its own header forbids without a human
-- re-measure. Only WHERE the work runs changes.
--
-- WHY ITS OWN JOB rather than a fifth entry in refresh_gate_snapshots(). That
-- job is already at 82.3 s of its 120 s budget (release_gate_checks 43.0 s, tags
-- 28.5 s, events 6.8 s, personalities 4.1 s, measured 2026-12-07) and it
-- auto-paused on 2026-12-06 after three 60 s cancellations. Adding ~54 s would
-- put it over. Its array is also asserted by scripts/ci/gate-snapshot-refresh.test.mjs,
-- and restating that reviewed body to append one element is a collision surface.
--
-- CADENCE. Hourly, not every ten minutes: the two candidate sets can only
-- diverge when a migration applies, and ~54 s of full-corpus search every ten
-- minutes is a 9% duty cycle of pure search load on a disk-constrained instance.
-- Hourly is 24x finer than the daily gate it feeds and costs ~1.5%.

create or replace function public.refresh_search_facets_parity_snapshot()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_t0      timestamptz := clock_timestamp();
  v_res     jsonb;
  v_budget  int;
begin
  -- BUDGET GUARD. Ten full-corpus search calls measured ~54 s. Under a short
  -- budget this cannot finish, and the cancellation would be written to
  -- last_error — which readGateSnapshot() treats as "no usable snapshot" and
  -- answers by calling the live RPC that is already timing out. Refusing is the
  -- honest outcome: absence of a snapshot must not be recorded as a finding.
  -- 0 means no limit (a direct psql/db-push session).
  select setting::int into v_budget from pg_settings where name = 'statement_timeout';
  if v_budget <> 0 and v_budget < 90000 then
    raise exception
      'refresh_search_facets_parity_snapshot: insufficient budget (statement_timeout=%ms, need >=90000ms or 0)',
      v_budget;
  end if;

  begin
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
      into v_res
      from public.search_facets_parity_failures() x;

    insert into public.gate_snapshots
           (rpc, result, computed_at, duration_ms, last_attempt_at, last_error)
    values ('search_facets_parity_failures', v_res, now(),
            round(extract(epoch from clock_timestamp() - v_t0) * 1000)::int, now(), null)
    on conflict (rpc) do update
       set result = excluded.result, computed_at = excluded.computed_at,
           duration_ms = excluded.duration_ms,
           last_attempt_at = excluded.last_attempt_at, last_error = null;

    return jsonb_build_object(
      'rpc', 'search_facets_parity_failures', 'status', 'ok',
      'failures', jsonb_array_length(v_res),
      'duration_ms', round(extract(epoch from clock_timestamp() - v_t0) * 1000)::int);
  exception when others then
    -- Keep the previous good result; record why this refresh failed. Identical
    -- discipline to refresh_gate_snapshots().
    insert into public.gate_snapshots (rpc, last_attempt_at, last_error)
    values ('search_facets_parity_failures', now(), sqlstate || ': ' || sqlerrm)
    on conflict (rpc) do update
       set last_attempt_at = excluded.last_attempt_at, last_error = excluded.last_error;
    return jsonb_build_object('rpc', 'search_facets_parity_failures',
                              'status', sqlstate || ': ' || sqlerrm);
  end;
end
$fn$;

comment on function public.refresh_search_facets_parity_snapshot() is
  'Hourly: records search_facets_parity_failures() into gate_snapshots so CI reads a precomputed verdict instead of a ~54 s query under PostgREST''s 8 s wall. Writes nothing on failure except last_error, preserving the last good result.';

-- CREATE FUNCTION grants EXECUTE to PUBLIC, so narrowing needs an explicit
-- REVOKE: a bare grant to service_role would revoke nothing.
revoke all on function public.refresh_search_facets_parity_snapshot() from public;
grant execute on function public.refresh_search_facets_parity_snapshot() to service_role;

-- Registry is canonical; an rpc-only action cannot be recreated by
-- sync_automations_to_cron, so the command is stored here (99991796583128).
--
-- RUN BOOKKEEPING IS FAMILY C. admin_automation_effective_command() wraps only
-- the commands that post over net.http_post; a pure-SQL rpc command like this
-- one is returned unchanged, so nothing here carries
-- admin_automation_run_begin -- verified against prod in a rolled-back dry run
-- (wrapped=f), and the live gate_snapshots_refresh command is unwrapped for the
-- same reason. Runs are recorded by admin_automation_project_cron_runs() from
-- cron.job_run_details. Do not "fix" this by hand-wrapping the command.
insert into public.admin_automations
  (slug, name, description, managed_by, trigger, action, schedule, enabled,
   lifecycle_state, consecutive_failures, consecutive_partials, last_run_status)
values (
  'search_facets_parity_snapshot', 'search_facets parity snapshot',
  'Hourly: record search_facets/search_hybrid candidate-set parity into gate_snapshots. The probe costs ~54 s and cannot run under PostgREST''s 8 s limit; CI reads the snapshot with a 180 min freshness limit.',
  'system', '{"type":"schedule"}'::jsonb,
  jsonb_build_object('type', 'cron', 'jobname', 'search_facets_parity_snapshot',
    'command', 'SET statement_timeout = ''240s''; SELECT public.refresh_search_facets_parity_snapshot();'),
  '37 * * * *', true, 'active', 0, 0, null
)
on conflict (slug) do update
set action = excluded.action, schedule = excluded.schedule,
    description = excluded.description, enabled = true, lifecycle_state = 'active',
    consecutive_failures = 0, consecutive_partials = 0, last_run_status = null;

do $schedule$
declare
  v_command text;
begin
  select public.admin_automation_effective_command(slug, action->>'command')
    into v_command from public.admin_automations where slug = 'search_facets_parity_snapshot';
  perform cron.schedule('search_facets_parity_snapshot', '37 * * * *', v_command);

  -- P1: registry and cron must agree, and both be live. A job that exists but is
  -- inactive, or a registry row the reconciler would disable, leaves the snapshot
  -- frozen — which the reader reports as stale rather than as a pass, but is
  -- still a silently dead gate.
  if not exists (
    select 1 from cron.job j join public.admin_automations a on a.slug = j.jobname
     where j.jobname = 'search_facets_parity_snapshot' and j.active and a.enabled
       and a.lifecycle_state = 'active' and a.consecutive_failures = 0
       and a.action->>'type' = 'cron' and j.schedule = a.schedule
       and j.command = v_command
  ) then
    raise exception 'P1 failed: search_facets_parity_snapshot registry and cron must be active and agree';
  end if;

  -- P2: the scheduled command must carry a budget the function will accept.
  -- Without this the job runs, the guard raises, and the gate reads stale
  -- forever while every run reports "success".
  if v_command not like '%240s%' then
    raise exception 'P2 failed: scheduled command must set a >=90s statement_timeout, got %', v_command;
  end if;

  -- NO P3 HERE, DELIBERATELY. The obvious third postcondition is to call the
  -- function under a short budget and assert the guard fires. It is not written
  -- because `SET LOCAL statement_timeout` is a no-op under `db push`: the guard
  -- would not fire, the assertion would raise, and `db push` aborts on the first
  -- failing file and takes every migration queued behind it -- a repo-wide
  -- outage to test one branch. The guard is asserted behaviourally in
  -- scripts/ci/search-facets-parity-snapshot.test.mjs instead, where a false
  -- alarm costs one PR.
end
$schedule$;
