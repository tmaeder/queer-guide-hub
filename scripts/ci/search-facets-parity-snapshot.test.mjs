import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { withIsolatedPostgres } from './isolated-postgres.mjs';

const MIGRATION = '99991796656726';
const migrationDirectory = 'supabase/migrations';
const migrationFile = readdirSync(migrationDirectory).find((n) => n.startsWith(MIGRATION));
const migration = readFileSync(join(migrationDirectory, migrationFile), 'utf8');
const script = readFileSync('scripts/check-search-facets-parity.mjs', 'utf8');

// The migration's own header and the script's header both quote the defect and
// the forbidden shortcuts verbatim, so every negative assertion below runs over
// comment-stripped source. An unstripped `includes` passes while the statement
// it guards is gone.
const stripSql = (s) => s.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const stripJs = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const migrationCode = stripSql(migration);
const scriptCode = stripJs(script);

// Only pg_cron's storage API and the two upstream search functions are
// substituted. The migration's own function body, its registry upsert and both
// postconditions execute their real SQL.
const harness = `
  create role service_role;
  create schema cron;
  create table cron.job(jobid bigint generated always as identity primary key,
    jobname text unique, schedule text, command text, active boolean default true);
  create function cron.schedule(text,text,text) returns bigint language sql as $$
    insert into cron.job(jobname,schedule,command) values($1,$2,$3)
    on conflict(jobname) do update set schedule=$2,command=$3,active=true returning jobid $$;
  create table admin_automations(slug text primary key,name text,description text,managed_by text,
    trigger jsonb,action jsonb,schedule text,enabled boolean,lifecycle_state text default 'active',
    consecutive_failures int default 0,consecutive_partials int default 0,last_run_status text,
    auto_pause_threshold int default 3);
  -- FAITHFUL TO PROD, and the first draft was not. The real
  -- admin_automation_effective_command only wraps commands that post over
  -- net.http_post (the tracked-caller families A and B); a pure-SQL rpc command
  -- like this one is returned unchanged, exactly as the live
  -- gate_snapshots_refresh command is. A wrapping stub made an assertion that
  -- the command must contain admin_automation_run_begin pass here while being
  -- false on prod -- caught by the rolled-back prod dry run, not by this file.
  create function admin_automation_effective_command(text,text) returns text language sql as $$
    select $2 $$;
  create table gate_snapshots(rpc text primary key, result jsonb, computed_at timestamptz,
    duration_ms int, last_attempt_at timestamptz, last_error text);
  -- Controllable stub: 'ok' returns no failures, 'diverge' returns one, 'boom' raises.
  create table parity_stub_mode(mode text);
  insert into parity_stub_mode values('ok');
  -- The real function carries set search_path to 'public','extensions','pg_temp'.
  -- The stub must too: refresh_search_facets_parity_snapshot runs under
  -- search_path '' and that propagates into any callee without its own.
  create function search_facets_parity_failures()
    returns table(probe text, hybrid_total bigint, facet_total bigint, detail text)
    language plpgsql stable set search_path to 'public', 'pg_temp' as $$
  declare m text;
  begin
    select mode into m from parity_stub_mode;
    if m = 'boom' then raise exception 'stub upstream failure'; end if;
    if m = 'diverge' then
      return query select 'gated:anon'::text, 7::bigint, 81::bigint, 'leak'::text;
    end if;
    return;
  end $$;
`;

test('parity snapshot: migration registers the hourly cron and the registry row agrees', () =>
  withIsolatedPostgres((sql) => {
    sql(harness);
    sql(migration);

    assert.equal(
      sql(`select schedule from cron.job where jobname='search_facets_parity_snapshot' and active`),
      '37 * * * *',
      'the cron must exist, be active and run hourly',
    );
    assert.equal(
      sql(`select enabled and lifecycle_state='active' and consecutive_failures=0
             and action->>'type'='cron'
             and action->>'jobname'='search_facets_parity_snapshot'
           from admin_automations where slug='search_facets_parity_snapshot'`),
      't',
      'the registry row is canonical and must be live',
    );
    // The budget is the whole point: a job scheduled without one runs, trips the
    // guard, and leaves the gate reading stale while every run reports success.
    assert.match(
      sql(`select command from cron.job where jobname='search_facets_parity_snapshot'`),
      /statement_timeout\s*=\s*'240s'/,
      'the scheduled command must raise the budget well above 90 s',
    );
    // What is scheduled must be what admin_automation_effective_command derives
    // from the registry -- which for this pure-SQL command is the command
    // itself. Run bookkeeping therefore comes from the family-C projector
    // (admin_automation_project_cron_runs, sampled from cron.job_run_details),
    // the same as gate_snapshots_refresh. Do NOT "fix" this by asserting a
    // run_begin wrapper: prod does not add one here.
    assert.equal(
      sql(`select j.command = public.admin_automation_effective_command(a.slug, a.action->>'command')
           from cron.job j join admin_automations a on a.slug=j.jobname
           where j.jobname='search_facets_parity_snapshot'`),
      't',
      'the scheduled command must equal the derived command',
    );
    assert.match(
      sql(`select command from cron.job where jobname='search_facets_parity_snapshot'`),
      /select public\.refresh_search_facets_parity_snapshot\(\)/i,
      'the scheduled command must actually call the refresher',
    );
  }));

test('parity snapshot: the budget guard refuses a short statement_timeout', () =>
  withIsolatedPostgres((sql) => {
    sql(harness);
    sql(migration);

    // This is the assertion the migration deliberately does NOT make as a
    // postcondition: `SET LOCAL statement_timeout` is a no-op under `db push`,
    // so asserting it there would abort db push for the whole repo. Here a false
    // alarm costs one PR.
    assert.throws(
      () => sql(`set statement_timeout='8s'; select refresh_search_facets_parity_snapshot();`),
      /insufficient budget/,
      'an 8 s budget cannot complete ~54 s of search and must be refused, not recorded',
    );
    // A refusal must leave NO row: recording it as last_error would make the CI
    // reader fall back to the live call, which is the failure being fixed.
    assert.equal(
      sql(`select count(*) from gate_snapshots where rpc='search_facets_parity_failures'`),
      '0',
      'a refused run must not write a snapshot row at all',
    );
  }));

test('parity snapshot: a clean run records [], a divergence records the row', () =>
  withIsolatedPostgres((sql) => {
    sql(harness);
    sql(migration);

    sql(`set statement_timeout=0; select refresh_search_facets_parity_snapshot();`);
    assert.equal(
      sql(`select result::text || '|' || (last_error is null)::text
           from gate_snapshots where rpc='search_facets_parity_failures'`),
      '[]|true',
      'in step must record an empty array and clear last_error',
    );
    assert.equal(
      sql(`select computed_at is not null and duration_ms is not null
           from gate_snapshots where rpc='search_facets_parity_failures'`),
      't',
      'computed_at drives the reader freshness check and must be set',
    );

    sql(`update parity_stub_mode set mode='diverge';
         set statement_timeout=0; select refresh_search_facets_parity_snapshot();`);
    assert.match(
      sql(`select result::text from gate_snapshots where rpc='search_facets_parity_failures'`),
      /gated:anon/,
      'a divergence must reach the snapshot, or the gate can never go red',
    );
  }));

test('parity snapshot: an upstream failure preserves the last good result', () =>
  withIsolatedPostgres((sql) => {
    sql(harness);
    sql(migration);

    sql(`set statement_timeout=0; select refresh_search_facets_parity_snapshot();`);
    sql(`update parity_stub_mode set mode='boom';
         set statement_timeout=0; select refresh_search_facets_parity_snapshot();`);

    // Same discipline as refresh_gate_snapshots: keep the previous good result
    // and say why this refresh failed. last_error is what makes the reader fall
    // back rather than trust a frozen verdict.
    assert.equal(
      sql(`select result::text from gate_snapshots where rpc='search_facets_parity_failures'`),
      '[]',
      'the previous good result must survive a failed refresh',
    );
    assert.match(
      sql(`select last_error from gate_snapshots where rpc='search_facets_parity_failures'`),
      /stub upstream failure/,
      'the failure reason must be recorded for the reader to see',
    );
  }));

test('parity snapshot: EXECUTE is not left granted to PUBLIC', () =>
  withIsolatedPostgres((sql) => {
    sql(harness);
    sql(migration);

    // CREATE FUNCTION grants EXECUTE to PUBLIC, so a bare grant to service_role
    // revokes nothing. This is a SECURITY DEFINER function that writes.
    assert.equal(
      sql(`select has_function_privilege('public','public.refresh_search_facets_parity_snapshot()','execute')`),
      'f',
      'PUBLIC must not keep EXECUTE on a SECURITY DEFINER writer',
    );
  }));

test('parity snapshot: the gate reads the snapshot and still falls back', () => {
  assert.match(scriptCode, /import \{ readGateSnapshot \} from '\.\/lib\/gate-rpc\.mjs'/,
    'the shared reader is reused, not restated');
  assert.match(scriptCode, /PARITY_SNAPSHOT_MAX_AGE_MIN\s*=\s*180/,
    '180 min is two missed hourly refreshes; the 30 min default could never be satisfied');
  assert.match(scriptCode, /readGateSnapshot\(\s*\n?\s*BASE,\s*KEY,\s*'search_facets_parity_failures',\s*PARITY_SNAPSHOT_MAX_AGE_MIN\)/,
    'the gate must read the snapshot for this exact rpc, with the widened limit');

  // The fallback is load-bearing: readGateSnapshot returns null on a stale or
  // failed snapshot, and a gate that then checked nothing would report "in step".
  assert.match(scriptCode, /if \(snapshot\) \{[\s\S]*?\} else \{[\s\S]*?search_facets_parity_probe_failures/,
    'a null snapshot must fall back to the live per-probe loop, never to a pass');

  // The vacuity guard must hold on BOTH paths, so it stays outside the branch.
  const guardAt = scriptCode.indexOf('returned no probes');
  const snapshotAt = scriptCode.indexOf('readGateSnapshot(');
  assert.ok(guardAt > 0 && snapshotAt > guardAt,
    'the empty-probe-list guard must run before the snapshot read, so it covers both paths');
});

test('parity snapshot: none of the three forbidden shortcuts was taken', () => {
  // The header names these explicitly: no raised timeout, no retry, no probe
  // dropped.
  //
  // SCOPE THESE TO THE CLAIM, NOT THE WORD. A first draft banned the bare words
  // /statement_timeout/ and /retry/ and FAILED on correct code: the script's own
  // diagnostics say "the 8s statement_timeout on `authenticator`" and "before
  // reaching for a retry or a longer timeout". Those are string literals, not
  // comments, so stripping comments does not remove them. The forbidden thing is
  // SETTING the timeout and LOOPING on failure, so assert that instead -- and
  // note this failed in the cheap direction; the same width in a negative
  // assertion passes while the thing it guards is gone.
  assert.doesNotMatch(scriptCode, /statement_timeout\s*=/,
    'the gate must not try to raise PostgREST\'s 8 s limit');
  assert.doesNotMatch(scriptCode, /\bsetTimeout\b|\bsleep\b/i,
    'no backoff: a retry hides the slow query instead of moving it');

  // The single fetch helper must still give up on the first non-200 rather than
  // re-issuing it. This is the structural form of "no retry".
  const rpcBody = scriptCode.slice(scriptCode.indexOf('async function rpc('),
                                   scriptCode.indexOf('const probes ='));
  assert.equal((rpcBody.match(/await fetch\(/g) || []).length, 1,
    'the rpc helper must issue exactly one request');
  assert.match(rpcBody, /if \(!r\.ok\)[\s\S]*process\.exit\(1\)/,
    'a non-200 must exit, not loop: an unreachable gate is not a passing gate');

  // No probe dropped: the registry is still the source of the probe list, and
  // the snapshot path runs search_facets_parity_failures(), which cross-joins
  // every probe rather than a subset.
  assert.match(scriptCode, /search_facets_parity_probes/,
    'the probe list must still come from the registry');
  assert.match(migrationCode, /search_facets_parity_failures\(\)/,
    'the snapshot must run the all-probes function, not a hand-picked subset');
  assert.doesNotMatch(migrationCode, /search_facets_parity_probe_failures\s*\(/,
    'the snapshot must not call a single probe, which would silently drop the rest');
});

test('parity snapshot: refresh_gate_snapshots is left untouched', () => {
  // That job is at 82.3 s of its 120 s budget and auto-paused on 2026-12-06.
  // Appending to it would push it over, and its array is asserted by a sibling
  // test whose reviewed body would have to be restated.
  assert.doesNotMatch(migrationCode, /refresh_gate_snapshots/,
    'the existing snapshot job must not be modified by this migration');
});
