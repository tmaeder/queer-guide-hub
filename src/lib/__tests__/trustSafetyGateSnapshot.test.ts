import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The required "Trust & safety gates" check reads trust_safety_gate_status()
 * from gate_snapshots first (99991797022242), because on 2026-12-11 the live
 * call took 7.5-8.5s against the 8s service_role ceiling on a CPU-starved
 * instance, and the cheaper SQL (99991797011897) still took 2.9-3.8s.
 *
 * The fix depends on three properties, each of which a later change could undo
 * silently:
 *   1. refresh_gate_snapshots() keeps computing trust_safety_gate_status
 *      (a restated body drops it, and the gate quietly falls back to the slow
 *      live call on every run);
 *   2. the migration patches the live body instead of restating it, and
 *      seeds + verifies the row by executing the function;
 *   3. the script reads the snapshot BEFORE the live call, on both the first
 *      attempt and the delayed retry, and the live call is still the fallback.
 *
 * Every assertion runs over comment-stripped text: the migration header and the
 * script's comments quote the strings being asserted.
 */

const DIR = join(process.cwd(), 'supabase/migrations');
const FIX = '99991797022242_trust_safety_gate_status_snapshot.sql';

const stripSqlComments = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
const stripJsComments = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const read = (f: string) => stripSqlComments(readFileSync(join(DIR, f), 'utf8'));

const block = (sql: string, tag: string) => {
  const open = sql.indexOf(`do $${tag}$`);
  const close = sql.indexOf(`$${tag}$;`, open + 1);
  return open < 0 || close < 0 ? '' : sql.slice(open, close + tag.length + 3);
};

describe('trust_safety_gate_status snapshot migration', () => {
  const sql = read(FIX);
  const patch = block(sql, 'patch');
  const seed = block(sql, 'seed');
  const verify = block(sql, 'verify');

  it('has all three blocks (a missing block makes every scoped assertion vacuous)', () => {
    expect(files).toContain(FIX);
    expect(patch.length).toBeGreaterThan(200);
    expect(seed.length).toBeGreaterThan(200);
    expect(verify.length).toBeGreaterThan(200);
  });

  it('patches refresh_gate_snapshots from pg_get_functiondef, never restates it', () => {
    expect(patch).toMatch(
      /pg_get_functiondef\('public\.refresh_gate_snapshots\(\)'::regprocedure\)/,
    );
    expect(patch).toMatch(/execute\s+replace\(v_def,\s*v_anchor,\s*v_new\)/i);
    expect(sql).not.toMatch(/create\s+or\s+replace\s+function\s+public\.refresh_gate_snapshots/i);
    // The new list keeps tag_hygiene_stats and appends the new RPC.
    expect(patch).toMatch(/''tag_hygiene_stats'',\\n\s*''trust_safety_gate_status''\\n\s*\] loop/);
  });

  it('refuses a missing or repeated anchor instead of patching blind', () => {
    expect(patch).toMatch(/if v_at = 0 then\s*raise exception/i);
    expect(patch).toMatch(
      /if position\(v_anchor in substr\(v_def, v_at \+ 1\)\) > 0 then\s*raise exception/i,
    );
  });

  it('seeds the snapshot by EXECUTING the function, in the shape the reader accepts', () => {
    expect(seed).toMatch(
      /coalesce\(jsonb_agg\(to_jsonb\(x\)\),\s*'\[\]'::jsonb\)[\s\S]*from public\.trust_safety_gate_status\(\) x/i,
    );
    expect(seed).toMatch(/'trust_safety_gate_status'/);
    expect(seed).toMatch(/last_error\s*=\s*null/i);
  });

  it('verifies the list, the proconfig and all seven gates, and each check RAISES', () => {
    for (const rpc of [
      'trust_safety_gate_status',
      'release_gate_checks',
      'personality_quality_gate_checks',
      'event_quality_gate_checks',
      'tag_hygiene_stats',
    ]) {
      expect(verify).toContain(`''${rpc}''`);
    }
    expect(verify).toContain(`'search_path=""' = any (v_cfg)`);
    for (const gate of [
      'country_rights_unaccounted',
      'crim_consistency',
      'dup_integrity',
      'hotline_link_broken',
      'hotline_unreachable',
      'hotline_unverified',
      'person_outing_guard',
    ]) {
      expect(verify).toContain(`'${gate}'`);
    }
    expect(verify.match(/raise exception 'P[0-9] failed/gi)?.length).toBe(6);
    // No short-circuit can neuter a check while its message survives.
    expect(verify).not.toMatch(/\bif\s+false\b|\bwhere\s+false\b|\bor\s+true\b/i);
  });

  it('no later migration restates refresh_gate_snapshots without the new RPC', () => {
    const later = files.filter((f) => f > FIX);
    for (const f of later) {
      const s = read(f);
      if (/create\s+or\s+replace\s+function\s+public\.refresh_gate_snapshots/i.test(s)) {
        expect(s, `${f} restates refresh_gate_snapshots`).toContain("'trust_safety_gate_status'");
      }
    }
  });
});

describe('check-trust-safety-gates.mjs reads the snapshot first', () => {
  const CODE = stripJsComments(
    readFileSync(join(process.cwd(), 'scripts/check-trust-safety-gates.mjs'), 'utf8'),
  );
  const SNAP_THEN_LIVE =
    /\(await readGateSnapshot\(BASE, KEY, 'trust_safety_gate_status'\)\) \?\? \(await callGates\(\)\)/g;

  it('on every attempt, including each delayed retry, falling back to the live call', () => {
    // ONE snapshot-then-live expression, and it is the attempt the retry helper
    // re-runs — so the first try and every retry read the snapshot first.
    expect(CODE.match(SNAP_THEN_LIVE) ?? []).toHaveLength(1);
    expect(CODE).toMatch(
      /const attemptGates = async \(\) =>\s*\(await readGateSnapshot\(BASE, KEY, 'trust_safety_gate_status'\)\)/,
    );
    expect(CODE).toMatch(/await retryWhileNotEvaluated\(attemptGates/);
  });

  it('never calls the function live without trying the snapshot first', () => {
    const live = CODE.match(/await callGates\(\)/g) ?? [];
    const guarded = CODE.match(SNAP_THEN_LIVE) ?? [];
    expect(live.length).toBe(guarded.length);
  });
});
