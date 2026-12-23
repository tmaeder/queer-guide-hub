-- Required PR gates: their own snapshot refresh, and one venues pass in
-- release_gate_checks_raw().
--
-- SYMPTOM. "Critical data-quality gates" and "Trust & safety gates" fail with
-- "not evaluated: 57014" on unrelated PRs whenever a gate snapshot is older
-- than SNAPSHOT_MAX_AGE_MIN (90): the scripts then call the RPC live, and the
-- live call cannot fit the 8 s PostgREST ceiling (#7088/#7089, 2026-12-23).
--
-- MEASURED ON PROD, 2026-12-23 11:05-11:30 UTC:
--   count(*) from generate_series(1, 1e6)   5.8-7.1 s   (~0.1 s on an idle core)
--   release_gate_checks()                    41 s        (raw part 27 s, 152k blocks)
--   tag_hygiene_stats()                      69 s        (46k hit + 13k read blocks)
--   26 active backends + 17 idle-in-transaction on a 2-core instance.
-- Every plan node is a shared-buffer hit. At normal CPU speed the two
-- functions do ~0.4 s and ~1 s of work, so no query shape reaches 4 s on this
-- instance today, and caching arms with the same 90-minute bound goes stale
-- in exactly the window that fails. This migration does NOT make the live
-- RPCs fit 8 s. It makes the snapshot they are read from stay fresh, and it
-- removes one full venues scan. No gate is loosened.
--
-- 1. REFRESH. gate_snapshots_refresh refreshes the stalest of five snapshots
--    every 12 minutes, so each is recomputed every ~60 min and two missed runs
--    put it past 90. The three snapshots the REQUIRED gates read
--    (release_gate_checks, tag_hygiene_stats, trust_safety_gate_status) get a
--    second job, gate_snapshots_refresh_required, that refreshes the stalest of
--    those three every 7 minutes (minutes 0,7,...,56; never the same minute as
--    3-59/12). Each is then recomputed about every 20 minutes and survives
--    three missed runs. The refresh function gains an RPC-list argument; the
--    zero-argument form keeps its five-RPC behaviour and the existing job's
--    command is unchanged.
--
-- 2. ONE VENUES PASS. release_gate_checks_raw() seq-scanned venues twice
--    (city_safety_gate_drift's venues arm, 15,961 pages, 7.0 s with its join;
--    venue_url_freshness, 2.5 s). Both read the same rows
--    (duplicate_of_id is null), so a materialized CTE counts both. The drift
--    predicate is copied out of the live body, not retyped. hr and cc move to
--    the top of the function so the CTE and the drift arms share them.
--    The other venues reads in this function are index probes
--    (dup_integrity over duplicate rows, venue_closed_seo, review_holds) and
--    are left alone.
--
-- Patched from pg_get_functiondef with exactly-once anchors, never restated
-- (99991797022242). P3 compares the old and the new body in ONE statement, so
-- both read the same snapshot.

-- ── 1. refresh function with an RPC list ─────────────────────────────────
create or replace function public.refresh_stalest_gate_snapshot(p_rpcs text[])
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
  if p_rpcs is null or cardinality(p_rpcs) = 0
     or not (p_rpcs <@ array[
       'release_gate_checks',
       'personality_quality_gate_checks',
       'event_quality_gate_checks',
       'tag_hygiene_stats',
       'trust_safety_gate_status'
     ]) then
    raise exception 'refresh_stalest_gate_snapshot: unknown gate RPC in %', p_rpcs
      using errcode = '22023';
  end if;

  select r into v_rpc
    from unnest(p_rpcs) r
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

create or replace function public.refresh_stalest_gate_snapshot()
returns jsonb
language sql
security definer
set search_path to ''
as $function$
  select public.refresh_stalest_gate_snapshot(array[
    'release_gate_checks',
    'personality_quality_gate_checks',
    'event_quality_gate_checks',
    'tag_hygiene_stats',
    'trust_safety_gate_status'
  ]);
$function$;

revoke all on function public.refresh_stalest_gate_snapshot(text[]) from public, anon, authenticated;
revoke all on function public.refresh_stalest_gate_snapshot() from public, anon, authenticated;

-- Registry is canonical (sync_automations_to_cron recreates a missing cron.job
-- from action.command); cron.schedule applies it now.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, lifecycle_state,
   auto_pause_threshold)
values
  ('PR gate snapshots refresh (required gates)',
   'gate_snapshots_refresh_required',
   jsonb_build_object(
     'type', 'cron',
     'jobname', 'gate_snapshots_refresh_required',
     'command', 'SELECT public.refresh_stalest_gate_snapshot(array[''release_gate_checks'',''tag_hygiene_stats'',''trust_safety_gate_status'']);'),
   true, '{"type":"schedule"}'::jsonb, '*/7 * * * *', '[]'::jsonb, 'system', 'active', 3)
on conflict (slug) do update
   set action = excluded.action, schedule = excluded.schedule, enabled = true,
       updated_at = now();

select cron.schedule(
  'gate_snapshots_refresh_required',
  '*/7 * * * *',
  'SELECT public.refresh_stalest_gate_snapshot(array[''release_gate_checks'',''tag_hygiene_stats'',''trust_safety_gate_status'']);'
);

-- ── 2. one venues pass in release_gate_checks_raw() ──────────────────────
do $patch$
declare
  v_def   text := pg_get_functiondef('public.release_gate_checks_raw()'::regprocedure);
  v_old   text;
  -- the hr/cc block inside city_safety_gate_drift, moved to the top
  v_cte_a text := E'    with hr as (\n';
  v_cte_z text := E'       where gp.place_type = ''city''\n    )\n';
  -- the drift predicate of the venues arm, reused verbatim
  v_pre_a text := E'      where t.duplicate_of_id is null\n        and ';
  v_pre_z text := E'\n    union all\n    select ''events'', count(*) from public.events t';
  v_arm_a text := E'    select ''venues'' tbl, count(*) cnt from public.venues t\n';
  v_url   text := E'    count(*) filter (\n'
                  '      where v.url_checked_at is null\n'
                  '         or v.url_checked_at < now() - interval ''90 days'')::bigint,\n'
                  '    jsonb_build_object(''with_website'', count(*))\n'
                  '  from public.venues v\n'
                  '  where v.duplicate_of_id is null\n'
                  '    and nullif(v.website, '''') is not null';
  v_top   text := E'AS $function$\n';
  v_ctes  text;
  v_pred  text;
  v_at    int;
  v_end   int;
  v_new   text;
begin
  if position('vpass' in v_def) > 0 then
    raise notice 'release_gate_checks_raw already shares one venues pass';
    return;
  end if;

  -- every anchor must occur exactly once
  foreach v_old in array array[v_cte_a, v_cte_z, v_pre_a, v_pre_z, v_arm_a, v_url, v_top] loop
    v_at := position(v_old in v_def);
    if v_at = 0 or position(v_old in substr(v_def, v_at + 1)) > 0 then
      raise exception 'release_gate_checks_raw: anchor % not found exactly once',
        quote_literal(left(v_old, 40));
    end if;
  end loop;

  -- hr/cc block (comments included), without the leading "    with "
  v_at  := position(v_cte_a in v_def);
  v_end := position(v_cte_z in v_def) + length(v_cte_z);
  v_ctes := substr(v_def, v_at, v_end - v_at);

  -- drift predicate of the venues arm
  v_at  := position(v_pre_a in v_def) + length(v_pre_a);
  v_end := position(v_pre_z in v_def);
  v_pred := substr(v_def, v_at, v_end - v_at);
  if position(v_arm_a in substr(v_def, 1, v_at)) = 0
     or position('cruising' in v_pred) = 0 then
    raise exception 'release_gate_checks_raw: venues drift predicate not where expected';
  end if;

  v_new := v_def;
  -- (a) the venues drift arm reads the shared pass
  v_new := replace(v_new,
    v_arm_a || E'      left join cc on cc.id = t.city_id\n' || v_pre_a || v_pred || v_pre_z,
    E'    select ''venues'' tbl, vp.drift cnt from vpass vp' || v_pre_z);
  -- (b) hr/cc leave the drift subquery
  v_new := replace(v_new, v_ctes, '');
  -- (c) venue_url_freshness reads the shared pass
  v_new := replace(v_new, v_url,
    E'    vp.url_stale,\n'
     '    jsonb_build_object(''with_website'', vp.with_website)\n'
     '  from vpass vp');
  -- (d) hr, cc and the one venues pass at the top of the function
  v_new := replace(v_new, v_top,
    v_top
    || E'  ' || ltrim(v_ctes)
    || E'  -- One scan of live venues serves city_safety_gate_drift (venues) and\n'
    || E'  -- venue_url_freshness. The drift predicate is the venues arm''s, verbatim.\n'
    || E'  , vpass as materialized (\n'
    || E'    select count(*) filter (where ' || v_pred || E') as drift,\n'
    || E'           count(*) filter (where nullif(t.website, '''') is not null\n'
    || E'                              and (t.url_checked_at is null\n'
    || E'                                   or t.url_checked_at < now() - interval ''90 days'')) as url_stale,\n'
    || E'           count(*) filter (where nullif(t.website, '''') is not null) as with_website\n'
    || E'      from public.venues t\n'
    || E'      left join cc on cc.id = t.city_id\n'
    || E'     where t.duplicate_of_id is null\n'
    || E'  )\n');

  if (length(v_new) - length(replace(v_new, E'public.venues t\n      left join cc', '')))
       / length(E'public.venues t\n      left join cc') <> 1
     or (length(v_new) - length(replace(v_new, 'from vpass vp', ''))) / length('from vpass vp') <> 2
     or (length(v_new) - length(replace(v_new, 'with hr as (', ''))) / length('with hr as (') <> 1 then
    raise exception 'release_gate_checks_raw: patch did not apply as expected';
  end if;

  -- keep the old body for P3's same-snapshot comparison
  execute replace(replace(v_def,
    'CREATE OR REPLACE FUNCTION public.release_gate_checks_raw()',
    'CREATE FUNCTION pg_temp.release_gate_checks_raw_before()'),
    'SECURITY DEFINER', '');

  execute v_new;
end
$patch$;

-- ── postconditions ───────────────────────────────────────────────────────
do $verify$
declare
  v_def  text := regexp_replace(pg_get_functiondef('public.release_gate_checks_raw()'::regprocedure),
                                '--[^\n]*', '', 'g');
  v_cfg  text[];
  v_rows bigint;
  v_diff bigint;
  v_cnt  bigint;
begin
  -- P1: venues is seq-scanned once; both arms read the shared pass.
  if (length(v_def) - length(replace(v_def, E'public.venues t\n      left join cc', '')))
       / length(E'public.venues t\n      left join cc') <> 1
     or (length(v_def) - length(replace(v_def, 'from vpass vp', ''))) / length('from vpass vp') <> 2
     or position('keep_cruising_gate' in v_def) = 0
     or position('t.category = ''cruising''' in v_def) = 0 then
    raise exception 'P1 failed: release_gate_checks_raw is not the one-venues-pass shape';
  end if;

  select proconfig into v_cfg from pg_proc
   where oid = 'public.release_gate_checks_raw()'::regprocedure;
  if v_cfg is distinct from array['search_path=public'] then
    raise exception 'P2 failed: release_gate_checks_raw proconfig changed: %', v_cfg;
  end if;

  -- P3: old and new bodies agree, read in ONE statement (same snapshot).
  -- Runs only when the patch ran in this session (the temp copy exists).
  if to_regprocedure('pg_temp.release_gate_checks_raw_before()') is not null then
    -- Counts and severity for every gate; detail for the two gates this
    -- migration rewrites (the other arms are unchanged SQL).
    select count(*),
           count(*) filter (
             where n.gate is null or o.gate is null
                or n.severity is distinct from o.severity
                or n.failures is distinct from o.failures
                or (n.gate in ('city_safety_gate_drift', 'venue_url_freshness')
                    and n.detail is distinct from o.detail)),
           count(*) filter (where n.gate in ('city_safety_gate_drift', 'venue_url_freshness'))
      into v_rows, v_diff, v_cnt
      from public.release_gate_checks_raw() n
      full join pg_temp.release_gate_checks_raw_before() o using (gate);
    if v_rows < 15 or v_cnt <> 2 or v_diff <> 0 then
      raise exception 'P3 failed: new release_gate_checks_raw differs from the old body (rows %, diff %)',
        v_rows, v_diff;
    end if;
  end if;

  -- P4: the required-gate refresh is scheduled in the registry and in cron.
  if not exists (
    select 1 from public.admin_automations a
      join cron.job j on j.jobname = a.action->>'jobname'
     where a.slug = 'gate_snapshots_refresh_required'
       and a.enabled
       and a.schedule = '*/7 * * * *'
       and j.schedule = a.schedule
       and j.command = a.action->>'command'
       and j.active) then
    raise exception 'P4 failed: gate_snapshots_refresh_required is not scheduled';
  end if;

  -- P5: the existing job still runs the zero-argument five-RPC form.
  if exists (select 1 from cron.job where jobname = 'gate_snapshots_refresh'
              and command is distinct from 'SELECT public.refresh_stalest_gate_snapshot();') then
    raise exception 'P5 failed: gate_snapshots_refresh command changed';
  end if;
  if position('''event_quality_gate_checks''' in
              regexp_replace(pg_get_functiondef('public.refresh_stalest_gate_snapshot()'::regprocedure),
                             '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P5 failed: the zero-argument refresh lost an RPC';
  end if;

  -- P6: neither refresh form is callable by anon or authenticated.
  if has_function_privilege('anon', 'public.refresh_stalest_gate_snapshot(text[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.refresh_stalest_gate_snapshot(text[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.refresh_stalest_gate_snapshot()', 'EXECUTE') then
    raise exception 'P6 failed: a refresh form is executable by anon or authenticated';
  end if;
end
$verify$;
