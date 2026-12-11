import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * trust_safety_gate_status() backs the REQUIRED "Trust & safety gates" check,
 * which calls it through PostgREST under `authenticator`'s 8s statement_timeout.
 * On 2026-12-11 it measured mean 2.4s / max 8.0s over 2,130 calls and timed out
 * twice in a row on PR #6477.
 *
 * Almost all of the cost was the dup_integrity arm: `NOT EXISTS (parent) OR
 * EXISTS (duplicate parent)` became a HASHED subplan over the WHOLE parent
 * table, read through an index-only scan on a stale visibility map
 * (venues_pkey: 53,195 blocks, 54,149 heap fetches, to check 15,354 pointers).
 * 99991797011897 groups the pointers by parent and probes each distinct parent
 * once, and sets enable_indexonlyscan = off on the function.
 *
 * What this guards against is a later migration silently undoing that: a
 * `create or replace` restating an older body (which reverts the arm AND, since
 * CREATE OR REPLACE resets proconfig, drops the SET), or an `alter function ...
 * reset`. Every assertion runs over comment-stripped SQL, because the
 * migration's own header quotes the old predicate verbatim.
 */

const DIR = join(process.cwd(), 'supabase/migrations');
const FIX = '99991797011897_trust_safety_gate_status_dup_arm.sql';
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

const TABLES = [
  ['venues', 'v'],
  ['events', 'e'],
  ['personalities', 'x'],
  ['news_articles', 'n'],
] as const;

// The old shape: a correlated NOT EXISTS keyed on the CHILD's pointer, which the
// planner hashes over the whole parent table.
const oldParentHash = (table: string, alias: string) =>
  new RegExp(
    `NOT\\s+EXISTS\\s*\\(\\s*SELECT\\s+1\\s+FROM\\s+${table}\\s+p\\s+WHERE\\s+p\\.id\\s*=\\s*${alias}\\.duplicate_of_id\\s*\\)`,
    'i',
  );

const RESTATE = /create\s+or\s+replace\s+function\s+public\.trust_safety_gate_status\s*\(/i;

describe('trust_safety_gate_status() cost fix', () => {
  const sql = read(FIX);
  const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;') + 8);
  const arm = sql.slice(sql.indexOf('$arm$'), sql.lastIndexOf('$arm$'));
  const afterPatch = sql.slice(sql.indexOf('$patch$;'));

  it('exists and patches the live body instead of restating it', () => {
    expect(files).toContain(FIX);
    expect(patch).toMatch(
      /pg_get_functiondef\('public\.trust_safety_gate_status\(\)'::regprocedure\)/,
    );
    expect(patch).toMatch(
      /execute\s+left\(v_def,\s*v_start\s*-\s*1\)\s*\|\|\s*v_new_arm\s*\|\|\s*substr\(v_def,\s*v_end\)/i,
    );
    expect(sql).not.toMatch(RESTATE);
  });

  it('asserts each splice anchor occurs exactly once, and raises when it does not', () => {
    expect(patch).toMatch(/position\(v_start_at in substr\(v_def, v_start \+ 1\)\) > 0/);
    expect(patch).toMatch(/position\(v_end_at in substr\(v_def, v_end \+ 1\)\) > 0/);
    expect(patch.match(/raise exception/gi)?.length).toBe(2);
  });

  it.each(TABLES)(
    'probes %s parents once per distinct parent, not by hashing the table',
    (table, alias) => {
      expect(arm).toMatch(
        new RegExp(
          `SELECT\\s+${alias}\\.duplicate_of_id\\s+AS\\s+d,\\s*count\\(\\*\\)\\s+AS\\s+n\\s+FROM\\s+${table}\\s+${alias}\\s+WHERE\\s+${alias}\\.duplicate_of_id\\s+IS\\s+NOT\\s+NULL\\s+GROUP\\s+BY\\s+1`,
          'i',
        ),
      );
      expect(arm).toMatch(
        new RegExp(
          `NOT\\s+EXISTS\\s*\\(\\s*SELECT\\s+1\\s+FROM\\s+${table}\\s+p\\s+WHERE\\s+p\\.id\\s*=\\s*g\\.d\\s+AND\\s+p\\.duplicate_of_id\\s+IS\\s+NULL\\s*\\)`,
          'i',
        ),
      );
      expect(arm).not.toMatch(oldParentHash(table, alias));
    },
  );

  it('sums all four tables into one bigint, as before', () => {
    expect(arm.match(/coalesce\(sum\(g\.n\),\s*0\)/gi)?.length).toBe(4);
    expect(arm).toMatch(/\)::bigint,\s*$/);
  });

  it('sets enable_indexonlyscan = off AFTER the CREATE OR REPLACE the patch executes', () => {
    // CREATE OR REPLACE resets proconfig to what the statement declares, so a
    // SET applied before it would be dropped by it.
    expect(afterPatch).toMatch(
      /alter\s+function\s+public\.trust_safety_gate_status\(\)\s+set\s+enable_indexonlyscan\s*=\s*off\s*;/i,
    );
  });

  it('verifies proconfig, the body and the function still answering all 7 gates', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(
      /if not \('enable_indexonlyscan=off' = any \(v_cfg\)\) then\s+raise exception 'P1 failed/,
    );
    expect(verify).toMatch(
      /if not \('search_path=public' = any \(v_cfg\)\) then\s+raise exception 'P2 failed/,
    );
    expect(verify).toMatch(/> 0 then\s+raise exception 'P3 failed/);
    expect(verify).toMatch(/= 0 then\s+raise exception 'P4 failed/);
    expect(verify).toMatch(/if v_rows <> 7[\s\S]*?raise exception 'P5 failed/);
    expect(verify).not.toMatch(/where\s+false|if\s+\(?false\)?\s+then/i);
  });

  describe('no later migration undoes it', () => {
    const later = files.filter((f) => f.slice(0, 14) > FIX_VERSION);

    it.each(later.length ? later : ['(none)'])('%s', (f) => {
      if (f === '(none)') return;
      const body = read(f);
      expect(body, `${f} resets the function's planner settings`).not.toMatch(
        /alter\s+function\s+public\.trust_safety_gate_status\(\)\s+reset/i,
      );
      if (!RESTATE.test(body)) return;
      // A restatement must carry the SET itself (CREATE OR REPLACE drops it)
      // and must not bring back the whole-table parent hash.
      expect(
        body,
        `${f} restates trust_safety_gate_status() without enable_indexonlyscan = off`,
      ).toMatch(/enable_indexonlyscan\s*(=|to)\s*'?off'?/i);
      for (const [table, alias] of TABLES) {
        expect(body, `${f} brings back the ${table} parent hash`).not.toMatch(
          oldParentHash(table, alias),
        );
      }
    });
  });
});
