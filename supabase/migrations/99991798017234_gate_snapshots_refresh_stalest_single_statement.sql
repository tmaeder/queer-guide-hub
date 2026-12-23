-- gate_snapshots_refresh: one stalest snapshot per run, as a single statement.
--
-- The hourly job ran `SET statement_timeout = '240s'; SELECT
-- public.refresh_gate_snapshots();` for ~2 min (all five gate RPCs, ~113 s).
-- pg_cron 1.6 here runs jobs over libpq (cron.use_background_workers = off),
-- and while the second statement of a multi-statement command runs, the
-- scheduler launches nothing: measured 2026-12-22/23, zero job starts in the
-- minutes 12:34, 16:34, 17:34 and 18:34, during each of which the only job
-- spanning the gap was this one. Another such command (venue_coord_snap,
-- `SET statement_timeout='300s'; SELECT ...`, ~236 s at 06:30) froze the
-- scheduler 06:31-06:33; the 06:33 refresh was then launched at 06:34:00 in a
-- burst of 89 jobs and failed with "job startup timeout" (2026-12-21, -22,
-- -23). One failed hourly run leaves the snapshots > 90 min old, and the PR
-- gates then call the RPCs live and hit the 8 s PostgREST ceiling.
--
-- Now: every 12 minutes (5 runs an hour) refresh only the stalest of the five
-- snapshots. Each RPC is still refreshed once an hour, so the database work is
-- unchanged (the instance is CPU-bound; see 99991796979417). Each run is one
-- statement taking at most ~51 s (tag_hygiene_stats), inside the 120 s default
-- statement_timeout, so no SET is needed and the scheduler is never blocked.
-- A single failed run delays one snapshot by 12 minutes (max age ~72 min).
--
-- refresh_gate_snapshots() stays as the manual all-at-once refresh. The RPC
-- list below must match it; P2 asserts that.

create or replace function public.refresh_stalest_gate_snapshot()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rpc text;
  v_t0  timestamptz := clock_timestamp();
  v_res jsonb;
begin
  select r into v_rpc
    from unnest(array[
      'release_gate_checks',
      'personality_quality_gate_checks',
      'event_quality_gate_checks',
      'tag_hygiene_stats',
      'trust_safety_gate_status'
    ]) r
    left join public.gate_snapshots g on g.rpc = r
   order by g.computed_at nulls first, g.last_attempt_at nulls first
   limit 1;

  begin
    if v_rpc = 'tag_hygiene_stats' then
      v_res := public.tag_hygiene_stats();
    else
      execute format(
        'select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I() x', v_rpc)
        into v_res;
    end if;

    insert into public.gate_snapshots as g
           (rpc, result, computed_at, duration_ms, last_attempt_at, last_error)
    values (v_rpc, v_res, now(),
            round(extract(epoch from clock_timestamp() - v_t0) * 1000)::int, now(), null)
    on conflict (rpc) do update
       set result = excluded.result, computed_at = excluded.computed_at,
           duration_ms = excluded.duration_ms, last_attempt_at = excluded.last_attempt_at,
           last_error = null;
    return jsonb_build_object(v_rpc, 'ok');
  exception when others then
    -- Keep the previous good result; record why this refresh failed.
    insert into public.gate_snapshots as g (rpc, last_attempt_at, last_error)
    values (v_rpc, now(), sqlstate || ': ' || sqlerrm)
    on conflict (rpc) do update
       set last_attempt_at = excluded.last_attempt_at, last_error = excluded.last_error;
    return jsonb_build_object(v_rpc, sqlstate || ': ' || sqlerrm);
  end;
end
$function$;

revoke all on function public.refresh_stalest_gate_snapshot() from public, anon, authenticated;

-- Registry is canonical (sync_automations_to_cron rewrites cron.job from it);
-- cron.alter_job applies it now.
do $apply$
declare
  v_cmd   text := 'SELECT public.refresh_stalest_gate_snapshot();';
  v_sched text := '3-59/12 * * * *';
  v_jobid bigint;
begin
  update public.admin_automations
     set schedule = v_sched,
         action = jsonb_set(action, '{command}', to_jsonb(v_cmd)),
         updated_at = now()
   where slug = 'gate_snapshots_refresh';

  select jobid into v_jobid from cron.job where jobname = 'gate_snapshots_refresh';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, schedule => v_sched, command => v_cmd);
  end if;
end
$apply$;

do $verify$
declare
  v_old text := pg_get_functiondef('public.refresh_gate_snapshots()'::regprocedure);
  v_new text := pg_get_functiondef('public.refresh_stalest_gate_snapshot()'::regprocedure);
  v_rpc text;
begin
  -- P1: registry and live cron (where present) run the single statement.
  if exists (select 1 from public.admin_automations
              where slug = 'gate_snapshots_refresh'
                and (action->>'command' is distinct from 'SELECT public.refresh_stalest_gate_snapshot();'
                     or schedule is distinct from '3-59/12 * * * *')) then
    raise exception 'P1 failed: registry row not updated';
  end if;
  if exists (select 1 from cron.job where jobname = 'gate_snapshots_refresh'
              and (command is distinct from 'SELECT public.refresh_stalest_gate_snapshot();'
                   or schedule is distinct from '3-59/12 * * * *')) then
    raise exception 'P1 failed: cron.job not updated';
  end if;

  -- P2: both functions cover the same five RPCs.
  foreach v_rpc in array array['release_gate_checks', 'personality_quality_gate_checks',
                               'event_quality_gate_checks', 'tag_hygiene_stats',
                               'trust_safety_gate_status'] loop
    if position('''' || v_rpc || '''' in v_old) = 0 or position('''' || v_rpc || '''' in v_new) = 0 then
      raise exception 'P2 failed: % missing from one of the refresh functions', v_rpc;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.refresh_stalest_gate_snapshot()', 'EXECUTE') then
    raise exception 'P3 failed: anon can execute refresh_stalest_gate_snapshot';
  end if;
end
$verify$;
