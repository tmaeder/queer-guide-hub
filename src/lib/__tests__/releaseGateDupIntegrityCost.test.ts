import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * release_gate_checks() backs the REQUIRED "Critical data-quality gates" check
 * (via the hourly gate_snapshots row, falling back to a live 8s call). Its
 * dup_integrity arm lives in release_gate_checks_raw() and probed venues_pkey
 * once per CHILD row: 15,597 probes, 62,394 blocks. 99991797083457 groups the
 * pointers by parent and probes each distinct parent once (9,676 probes).
 *
 * Unlike trust_safety_gate_status() (99991797011897) this function must NOT get
 * `enable_indexonlyscan = off`: its city_safety_gate_drift arm reads the
 * covering indexes of 99991792731455 index-only by design.
 *
 * Guards against a later migration restating an older body (reverting the arm)
 * or adding the function-wide SET. Assertions run over comment-stripped SQL,
 * because the migration's header quotes the old predicate.
 */

const DIR = join(process.cwd(), 'supabase/migrations');
const FIX = '99991797083457_release_gate_dup_integrity_grouped.sql';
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

const TABLES = ['venues', 'events', 'personalities', 'news_articles'] as const;

// The old shape: one primary-key probe per child row via a LEFT JOIN.
const perChildProbe = (table: string) =>
  new RegExp(
    `left\\s+join\\s+public\\.${table}\\s+d\\s+on\\s+d\\.id\\s*=\\s*t\\.duplicate_of_id`,
    'i',
  );

const RESTATE = /create\s+or\s+replace\s+function\s+public\.release_gate_checks_raw\s*\(/i;
const NO_IOS = /enable_indexonlyscan\s*(=|to)\s*'?off'?/i;

describe('release_gate_checks_raw() dup_integrity cost fix', () => {
  const sql = read(FIX);
  const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;') + 8);
  const arm = sql.slice(sql.indexOf('$arm$'), sql.lastIndexOf('$arm$'));
  const verify = sql.slice(sql.indexOf('do $verify$'));

  it('exists and patches the live body instead of restating it', () => {
    expect(files).toContain(FIX);
    expect(patch).toMatch(
      /pg_get_functiondef\('public\.release_gate_checks_raw\(\)'::regprocedure\)/,
    );
    expect(patch).toMatch(
      /execute\s+left\(v_def,\s*v_start\s*-\s*1\)\s*\|\|\s*v_new_arm\s*\|\|\s*substr\(v_def,\s*v_end\)/i,
    );
    expect(sql).not.toMatch(RESTATE);
  });

  it('asserts each splice anchor is found and occurs exactly once, and raises otherwise', () => {
    expect(patch).toMatch(
      /position\(v_start_at in substr\(v_def, v_start \+ 1\)\) > 0 then\s+raise exception/,
    );
    expect(patch).toMatch(
      /position\(v_end_at in substr\(v_def, v_start \+ v_end\)\) > 0 then\s+raise exception/,
    );
    expect(patch.match(/raise exception/gi)?.length).toBe(4);
  });

  it.each(TABLES)('probes %s parents once per distinct parent', (table) => {
    expect(arm).toMatch(
      new RegExp(
        `select\\s+t\\.duplicate_of_id\\s+as\\s+d,\\s*count\\(\\*\\)\\s+as\\s+n\\s+from\\s+public\\.${table}\\s+t\\s+where\\s+t\\.duplicate_of_id\\s+is\\s+not\\s+null\\s+group\\s+by\\s+1`,
        'i',
      ),
    );
    expect(arm).toMatch(
      new RegExp(
        `not\\s+exists\\s*\\(\\s*select\\s+1\\s+from\\s+public\\.${table}\\s+p\\s+where\\s+p\\.id\\s*=\\s*g\\.d\\s+and\\s+p\\.duplicate_of_id\\s+is\\s+null\\s*\\)`,
        'i',
      ),
    );
    expect(arm).not.toMatch(perChildProbe(table));
  });

  it('keeps the output shape: per-table bigint counts under the same keys', () => {
    expect(arm).toMatch(/sum\(cnt\)::bigint,\s*jsonb_object_agg\(tbl,\s*cnt\)/);
    expect(arm.match(/coalesce\(sum\(g\.n\),\s*0\)::bigint/gi)?.length).toBe(4);
    for (const t of TABLES) expect(arm).toContain(`'${t}'`);
  });

  it('does not turn index-only scans off for the whole function', () => {
    // The verify block names the setting in order to refuse it; scope to the statements.
    const statements = sql.slice(0, sql.indexOf('do $verify$'));
    expect(statements).not.toMatch(NO_IOS);
    expect(sql).not.toMatch(/alter\s+function\s+public\.release_gate_checks_raw/i);
  });

  it('verifies proconfig, the body, the cruising term and the function still answering', () => {
    expect(verify).toMatch(
      /if not \('search_path=public' = any \(v_cfg\)\) then\s+raise exception 'P1 failed/,
    );
    expect(verify).toMatch(
      /'enable_indexonlyscan=off' = any \(v_cfg\) then\s+raise exception 'P2 failed/,
    );
    expect(verify).toMatch(/> 0 then\s+raise exception 'P3 failed/);
    expect(verify).toMatch(/= 0 then\s+raise exception 'P4 failed/);
    expect(verify).toMatch(/cruising[\s\S]*?= 0 then\s+raise exception 'P5 failed/);
    expect(verify).toMatch(
      /\?& array\['venues', 'events', 'personalities', 'news_articles'\]\) then\s+raise exception 'P6 failed/,
    );
    expect(verify).toMatch(/if v_rows < 10 then\s+raise exception 'P7 failed/);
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
      for (const t of TABLES) {
        expect(body, `${f} brings back the per-child ${t} probe`).not.toMatch(perChildProbe(t));
      }
      expect(body, `${f} restates release_gate_checks_raw() with index-only scans off`).not.toMatch(
        NO_IOS,
      );
    });
  });
});
