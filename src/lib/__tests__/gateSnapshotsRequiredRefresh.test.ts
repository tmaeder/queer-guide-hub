import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SNAPSHOT_MAX_AGE_MIN } from '../../../scripts/lib/gate-rpc.mjs';

/**
 * Guards 99991798024524: the three snapshots the REQUIRED PR gates read get
 * their own 7-minute refresh, and release_gate_checks_raw() reads live venues
 * once for city_safety_gate_drift and venue_url_freshness.
 */
const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991798027287_gate_snapshots_required_refresh_and_venue_pass.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const REQUIRED_CMD =
  "SELECT public.refresh_stalest_gate_snapshot(array[''release_gate_checks'',''tag_hygiene_stats'',''trust_safety_gate_status'']);";
const FIVE = [
  'release_gate_checks',
  'personality_quality_gate_checks',
  'event_quality_gate_checks',
  'tag_hygiene_stats',
  'trust_safety_gate_status',
];

const section = (from: string, to: string) => sql.slice(sql.indexOf(from), sql.indexOf(to));

describe('required gate snapshot refresh', () => {
  it('the list form refuses any RPC outside the five gate RPCs', () => {
    const fn = section(
      'refresh_stalest_gate_snapshot(p_rpcs text[])',
      'refresh_stalest_gate_snapshot()\nreturns',
    );
    expect(fn).toMatch(
      /if p_rpcs is null or cardinality\(p_rpcs\) = 0\s+or not \(p_rpcs <@ array\[/,
    );
    for (const r of FIVE) expect(fn).toContain(`'${r}'`);
    expect(fn).toMatch(/using errcode = '22023'/);
    expect(fn).toMatch(/from unnest\(p_rpcs\) r/);
  });

  it('the zero-argument form still refreshes all five', () => {
    const fn = section('refresh_stalest_gate_snapshot()\nreturns', 'revoke all');
    expect(fn).toMatch(/language sql/);
    for (const r of FIVE) expect(fn).toContain(`'${r}'`);
  });

  it('schedules the same command every 7 minutes in the registry and in cron', () => {
    expect(sql.split(REQUIRED_CMD).length - 1).toBe(2);
    expect(sql.match(/'\*\/7 \* \* \* \*'/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sql).toMatch(/'gate_snapshots_refresh_required'/);
    expect(sql).toMatch(/select cron\.schedule\(\s+'gate_snapshots_refresh_required'/);
  });

  it('does not widen the 90-minute snapshot limit the PR gates read with', () => {
    expect(SNAPSHOT_MAX_AGE_MIN).toBe(90);
  });

  it('revokes both refresh forms from anon and authenticated', () => {
    expect(sql).toMatch(
      /revoke all on function public\.refresh_stalest_gate_snapshot\(text\[\]\) from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /revoke all on function public\.refresh_stalest_gate_snapshot\(\) from public, anon, authenticated/,
    );
  });
});

describe('release_gate_checks_raw venues pass', () => {
  const patch = section('do $patch$', '$patch$;');

  it('patches the live body instead of restating it', () => {
    expect(patch).toMatch(
      /pg_get_functiondef\('public\.release_gate_checks_raw\(\)'::regprocedure\)/,
    );
    // The only uppercase occurrence is the string replaced to build the temp copy.
    expect(sql).not.toMatch(/create\s+or\s+replace\s+function\s+public\.release_gate_checks_raw/);
    expect(sql.match(/CREATE OR REPLACE FUNCTION public\.release_gate_checks_raw/g)?.length).toBe(
      1,
    );
    expect(patch).toMatch(/anchor % not found exactly once/);
  });

  it('reuses the drift predicate from the live body, not a retyped copy', () => {
    expect(patch).toMatch(/count\(\*\) filter \(where ' \|\| v_pred \|\|/);
    expect(patch).toMatch(/position\('cruising' in v_pred\) = 0/);
  });

  it('keeps the old body as a temp function and compares in one statement', () => {
    expect(patch).toMatch(/CREATE FUNCTION pg_temp\.release_gate_checks_raw_before\(\)/);
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(
      /from public\.release_gate_checks_raw\(\) n\s+full join pg_temp\.release_gate_checks_raw_before\(\) o using \(gate\)/,
    );
    expect(verify).toMatch(/n\.failures is distinct from o\.failures/);
    expect(verify).toMatch(
      /if v_rows < 15 or v_cnt <> 2 or v_diff <> 0 then\s+raise exception 'P3 failed/,
    );
  });

  it('verify block raises on every postcondition', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) {
      expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
    }
    expect(verify).not.toMatch(/where\s+false|if\s+\(?false\)?\s+then/i);
  });
});
