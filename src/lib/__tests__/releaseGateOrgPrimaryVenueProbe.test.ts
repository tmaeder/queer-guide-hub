import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * release_gate_checks() backs the REQUIRED "Critical data-quality gates" check.
 * In release_gate_checks_raw()'s city_safety_gate_drift arm, the organizations
 * subquery asked "is this organization's primary venue gated?" with an EXISTS.
 * The planner turned that EXISTS into a hashed SubPlan that hash-joins all
 * ~120k venues against themselves (29k blocks, 3.5 s) to answer it for ~9.8k
 * organizations. 99991797092550 replaces it with a correlated scalar subquery,
 * which cannot be hashed and runs as two venues_pkey lookups per organization.
 *
 * Guards against a later migration restating an older body (bringing the EXISTS
 * back) or turning index-only scans off for the function. Assertions run over
 * comment-stripped SQL, because the migration's header quotes the old EXISTS.
 */

const DIR = join(process.cwd(), 'supabase/migrations');
const FIX = '99991797092550_release_gate_org_primary_venue_probe.sql';
const FIX_VERSION = FIX.slice(0, 14);

const stripComments = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const read = (f: string) => stripComments(readFileSync(join(DIR, f), 'utf8'));

// The hashable form: EXISTS over the primary venue joined to its parent.
const HASHABLE_EXISTS =
  /or\s+exists\s*\(\s*select\s+1\s+from\s+public\.venues\s+pv\s+left\s+join\s+public\.venues\s+ps\s+on\s+ps\.id\s*=\s*pv\.duplicate_of_id\s+where\s+pv\.id\s*=\s*t\.primary_venue_id/i;
// The per-organization form: a correlated scalar subquery, coalesced to false.
const SCALAR_PROBE =
  /or\s+coalesce\(\(select\s+\(pv\.duplicate_of_id\s+is\s+null\s+and\s+pv\.safety_gated\s+is\s+true\)\s+or\s+ps\.safety_gated\s+is\s+true\s+from\s+public\.venues\s+pv\s+left\s+join\s+public\.venues\s+ps\s+on\s+ps\.id\s*=\s*pv\.duplicate_of_id\s+where\s+pv\.id\s*=\s*t\.primary_venue_id\),\s*false\),\s*false\)/i;

const RESTATE = /create\s+or\s+replace\s+function\s+public\.release_gate_checks_raw\s*\(/i;
const NO_IOS = /enable_indexonlyscan\s*(=|to)\s*'?off'?/i;

// The E'' fragments of a PL/pgSQL text variable, joined back into one string.
const textVar = (block: string, name: string) => {
  const start = block.indexOf(`${name} text := `);
  const end = block.indexOf(';\n', start);
  const decl = block.slice(start, end);
  return [...decl.matchAll(/E'((?:[^'\\]|\\.|'')*)'/g)]
    .map((m) => m[1].replace(/\\n/g, '\n').replace(/''/g, "'"))
    .join('');
};

describe('release_gate_checks_raw() organizations primary-venue probe', () => {
  const sql = read(FIX);
  const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;') + 8);
  const verify = sql.slice(sql.indexOf('do $verify$'));

  it('exists and patches the live body instead of restating it', () => {
    expect(files).toContain(FIX);
    expect(patch).toMatch(
      /pg_get_functiondef\('public\.release_gate_checks_raw\(\)'::regprocedure\)/,
    );
    expect(patch).toMatch(
      /execute\s+left\(v_def,\s*v_pos\s*-\s*1\)\s*\|\|\s*v_new\s*\|\|\s*substr\(v_def,\s*v_pos\s*\+\s*length\(v_old\)\)/i,
    );
    expect(sql).not.toMatch(RESTATE);
  });

  it('asserts the EXISTS is found and occurs exactly once, and raises otherwise', () => {
    expect(patch).toMatch(/if v_pos = 0 then\s+raise exception/);
    expect(patch).toMatch(
      /position\(v_old in substr\(v_def, v_pos \+ 1\)\) > 0 then\s+raise exception/,
    );
    expect(patch.match(/raise exception/gi)?.length).toBe(2);
  });

  it('replaces exactly the hashable EXISTS with the per-organization scalar probe', () => {
    const oldText = textVar(patch, 'v_old');
    const newText = textVar(patch, 'v_new');
    expect(oldText).toMatch(HASHABLE_EXISTS);
    expect(oldText).toMatch(/or ps\.safety_gated is true\)\), false\)\n$/);
    expect(newText).toMatch(SCALAR_PROBE);
    expect(newText).not.toMatch(/exists/i);
    // Same condition on both sides: the gated primary venue or its gated parent.
    for (const t of [oldText, newText]) {
      expect(t).toContain('pv.duplicate_of_id is null and pv.safety_gated is true');
      expect(t).toContain('ps.safety_gated is true');
    }
  });

  it('does not turn index-only scans off for the whole function', () => {
    const statements = sql.slice(0, sql.indexOf('do $verify$'));
    expect(statements).not.toMatch(NO_IOS);
    expect(sql).not.toMatch(/alter\s+function\s+public\.release_gate_checks_raw/i);
  });

  it('verifies proconfig, the body, the earlier fixes and old-vs-new agreement', () => {
    expect(verify).toMatch(
      /if not \('search_path=public' = any \(v_cfg\)\) then\s+raise exception 'P1 failed/,
    );
    expect(verify).toMatch(
      /'enable_indexonlyscan=off' = any \(v_cfg\) then\s+raise exception 'P2 failed/,
    );
    expect(verify).toMatch(/> 0 then\s+raise exception 'P3 failed/);
    expect(verify).toMatch(/= 0 then\s+raise exception 'P4 failed/);
    expect(verify).toMatch(/cruising[\s\S]*?= 0 then\s+raise exception 'P5 failed/);
    expect(verify).toMatch(/public\.venues t'[\s\S]*?= 0 then\s+raise exception 'P6 failed/);
    // P7 runs the old EXISTS and the patched function in ONE select, so both
    // see one snapshot, and raises when they disagree.
    expect(verify).toMatch(
      /public\.release_gate_checks_raw\(\) r where r\.gate = 'city_safety_gate_drift'/,
    );
    expect(verify).toMatch(HASHABLE_EXISTS);
    expect(verify).toMatch(/into v_new_cnt, v_old_cnt;/);
    expect(verify).toMatch(/v_new_cnt bigint;\s+v_old_cnt bigint;/);
    expect(verify).toMatch(/if v_new_cnt is null then\s+raise exception 'P7 failed/);
    expect(verify).toMatch(
      /if v_new_cnt is distinct from v_old_cnt then\s+raise exception 'P7 failed/,
    );
    expect(verify).not.toMatch(/where\s+false|if\s+\(?false\)?\s+then/i);
  });

  describe('no later migration undoes it', () => {
    const later = files.filter((f) => f.slice(0, 14) > FIX_VERSION);

    it.each(later.length ? later : ['(none)'])('%s', (f) => {
      if (f === '(none)') return;
      const body = read(f);
      expect(body, `${f} turns index-only scans off for release_gate_checks_raw()`).not.toMatch(
        /alter\s+function\s+public\.release_gate_checks_raw\(\)\s+set\s+enable_indexonlyscan/i,
      );
      if (!RESTATE.test(body)) return;
      expect(body, `${f} brings back the hashable primary-venue EXISTS`).not.toMatch(
        HASHABLE_EXISTS,
      );
      expect(body, `${f} restates release_gate_checks_raw() with index-only scans off`).not.toMatch(
        NO_IOS,
      );
    });
  });
});
