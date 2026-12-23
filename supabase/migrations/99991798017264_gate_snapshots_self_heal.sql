-- gate_snapshots_refresh: retry a missed hourly refresh after 15 minutes.
--
-- SYMPTOM. "Critical data-quality gates" and "Trust & safety gates" fail with
-- "not evaluated: Postgres statement_timeout (57014)" on unrelated PRs. No gate
-- is failing; the RPC never finishes.
--
-- CAUSE. Both scripts read gate_snapshots first and call the RPC live only when
-- the snapshot is older than SNAPSHOT_MAX_AGE_MIN (90) or its refresh failed.
-- The refresh runs once an hour (99991796979417), so ONE missed run leaves the
-- snapshot stale from minute 90 until the next success, and every PR in that
-- window takes the live path. The live path cannot fit the 8s service_role
-- ceiling on this instance today (measured 2026-12-23 ~08:00 UTC, prod):
--
--   release_gate_checks()       19.3-35.1 s   (17 rows, all critical gates 0)
--   tag_hygiene_stats()         57.8 s
--   count(*) generate_series(1,1e6)   6.3-8.0 s   (~0.1 s on an idle core)
--
-- Every plan node was a shared-buffer HIT; a 15,917-page seq scan of venues
-- took 7.1 s. That is CPU starvation, not a plan or index problem, and no
-- rewrite buys 3-4x headroom from it. Not a regression of the 2026-12-22
-- venues rewrite either: the venues arms are the same seq/bitmap scans as
-- before, the table is simply 122k rows (38k when 20270401100400 measured it)
-- on a starved 2-core box.
--
-- The two misses that produced tonight's failures, from cron.job_run_details:
--
--   2026-12-22 22:33  failed  "job canceled"         (maintenance window)
--       -> snapshot from 21:33 was 172 min old at the 00:25/00:30 failures
--   2026-12-23 06:34  failed  "job startup timeout"  (pg_cron worker stall)
--       -> snapshot from 05:33 stale 07:03-07:35
--
-- FIX. Run the job every 15 minutes, and have refresh_gate_snapshots() skip any
-- RPC whose snapshot is under 50 minutes old and error-free. Steady state is
-- still one full refresh per hour (the three extra ticks are one indexed probe
-- per RPC), so the CPU budget 99991796979417 bought back is kept. A missed or
-- failed refresh is retried 15 minutes later, so a snapshot peaks at ~75 min,
-- inside the 90 min limit, and the live fallback stops being the normal path
-- after any hiccup.
--
-- The registry schedule is canonical (sync_automations_to_cron rewrites cron.job
-- from it), so both are set, as 99991796979417 did. The function is patched from
-- pg_get_functiondef, never restated, as 99991797022242 requires.

update public.admin_automations
   set schedule = '3,18,33,48 * * * *'
 where slug = 'gate_snapshots_refresh';

do $schedule$
declare
  v_job bigint;
begin
  select jobid into v_job from cron.job
   where jobname = (select coalesce(a.action->>'jobname', a.slug)
                      from public.admin_automations a where a.slug = 'gate_snapshots_refresh');
  if v_job is null then
    raise notice 'gate_snapshots_refresh has no cron job; schedule left to the registry';
  else
    perform cron.alter_job(v_job, schedule => '3,18,33,48 * * * *');
  end if;
end
$schedule$;

do $patch$
declare
  v_def    text := pg_get_functiondef('public.refresh_gate_snapshots()'::regprocedure);
  v_anchor text := E'  ] loop\n    v_t0 := clock_timestamp();';
  v_new    text := E'  ] loop\n'
    '    if exists (select 1 from public.gate_snapshots g\n'
    '                where g.rpc = v_rpc and g.last_error is null\n'
    '                  and g.computed_at > now() - interval ''50 minutes'') then\n'
    '      v_out := v_out || jsonb_build_object(v_rpc, ''fresh'');\n'
    '      continue;\n'
    '    end if;\n'
    '    v_t0 := clock_timestamp();';
  v_at     int;
begin
  if position('interval ''50 minutes''' in v_def) > 0 then
    raise notice 'refresh_gate_snapshots already skips fresh snapshots';
    return;
  end if;

  v_at := position(v_anchor in v_def);
  if v_at = 0 then
    raise exception 'refresh_gate_snapshots: loop anchor not found';
  end if;
  if position(v_anchor in substr(v_def, v_at + 1)) > 0 then
    raise exception 'refresh_gate_snapshots: loop anchor occurs more than once';
  end if;

  execute replace(v_def, v_anchor, v_new);
end
$patch$;

do $verify$
declare
  v_def text := regexp_replace(pg_get_functiondef('public.refresh_gate_snapshots()'::regprocedure),
                               '--[^\n]*', '', 'g');
begin
  if position('interval ''50 minutes''' in v_def) = 0
     or position('continue;' in v_def) = 0 then
    raise exception 'P1 failed: refresh_gate_snapshots does not skip fresh snapshots';
  end if;
  if position('''release_gate_checks''' in v_def) = 0
     or position('''personality_quality_gate_checks''' in v_def) = 0
     or position('''event_quality_gate_checks''' in v_def) = 0
     or position('''tag_hygiene_stats''' in v_def) = 0
     or position('''trust_safety_gate_status''' in v_def) = 0 then
    raise exception 'P2 failed: the patch dropped an RPC from refresh_gate_snapshots';
  end if;
  if exists (
    select 1 from public.admin_automations a
      left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
     where a.slug = 'gate_snapshots_refresh'
       and (a.schedule <> '3,18,33,48 * * * *'
            or (j.jobid is not null and j.schedule is distinct from a.schedule))) then
    raise exception 'P3 failed: gate_snapshots_refresh is not every 15 minutes in registry and cron';
  end if;
end
$verify$;
