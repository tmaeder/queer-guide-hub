import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cityRecomputeProblems } from '../../../scripts/lib/city-recompute-signals.mjs';
import { findUnstrippedAsserts } from '../../../scripts/check-functiondef-asserts.mjs';

// Guards `99991797085474`, the follow-up to the windowed city recomputes (99991797065203):
//   1. a per-job visit stamp in city_recompute_visits, so a row examined and found unchanged
//      leaves scope and `examined` can fall;
//   2. the self-closing trust arms (fillable-gap, thin-page, ghost-regained) apply on every run,
//      not only to cities inside the current window.
//
// Assertions run over SQL with LINE-LEADING comments stripped: the header quotes the anchors and
// the arm names, so an unstripped `toContain` passes against a file whose statement was deleted.
const MIGRATION = '99991797085474_city_recompute_window_gaps.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');

const region = (from: string, to?: string) => {
  const start = sql.indexOf(from);
  expect(start, `region anchor ${from} not found`).toBeGreaterThan(-1);
  const end = to ? sql.indexOf(to, start) : sql.length;
  expect(end, `region end ${to} not found after ${from}`).toBeGreaterThan(start);
  return sql.slice(start, end);
};

const PATCH = region('do $patch$', 'end $patch$;');
const COMPLETENESS = region(
  "pg_get_functiondef('public.run_city_completeness_recompute(boolean)'",
  "pg_get_functiondef('public.run_city_trust_recompute(boolean)'",
);
const TRUST = region(
  "pg_get_functiondef('public.run_city_trust_recompute(boolean)'",
  'end $patch$;',
);
const VERIFY = region('do $verify$');

describe('both recomputes are patched from the live windowed body', () => {
  it('never restates either function', () => {
    expect(sql).not.toMatch(
      /create\s+or\s+replace\s+function\s+public\.run_city_(trust|completeness)_recompute/i,
    );
    expect(PATCH.match(/execute v_out;/g)?.length).toBe(2);
  });

  it('refuses a missing or repeated anchor, a no-op patch, and an unwindowed body', () => {
    const helper = region('create or replace function pg_temp.patch_once', '$f$;');
    expect(helper).toContain('if v_n is distinct from 1 then');
    expect(PATCH.match(/if v_out = v_src then/g)?.length).toBe(2);
    // The marker checks read the COMMENT-STRIPPED body (v_code), never v_src: pg_get_functiondef()
    // returns comments too, so a marker named only in a comment would read as present.
    expect(PATCH.match(/position\('city_recompute_visits' in v_code\) > 0/g)?.length).toBe(2);
    expect(PATCH.match(/position\('window_hi' in v_code\) = 0/g)?.length).toBe(2);
    expect(PATCH).not.toMatch(/position\('(city_recompute_visits|window_hi)' in v_src\)/);
    expect(
      PATCH.match(
        /regexp_replace\(pg_get_functiondef\('public\.run_city_\w+_recompute\(boolean\)'::regprocedure\),\s*'--\[\^' \|\| chr\(10\) \|\| '\]\*', '', 'g'\)\s*into v_src, v_code;/g,
      )?.length,
    ).toBe(2);
  });

  it('passes the repo guard on pg_get_functiondef() assertions', () => {
    expect(findUnstrippedAsserts(raw)).toEqual([]);
  });

  it('keeps the window: the window line is required and stays in the batch WHERE', () => {
    expect(PATCH).toContain(
      "v_window constant text := E'      AND (v_lo IS NULL OR c.id > v_lo) AND c.id <= v_hi\\n';",
    );
    expect(COMPLETENESS).toContain(
      "perform pg_temp.patch_once(v_where, v_window, v_window, 'completeness window line');",
    );
    expect(VERIFY).toContain("position('c.id <= v_hi' in v_def) = 0");
  });
});

describe('gap 1: visit stamps', () => {
  it('rewrites exactly the three base arms to the effective visit stamp', () => {
    const helper = region('create or replace function pg_temp.eff_arms', '$f$;');
    expect(helper).toContain('if v_n <> 3 then');
    expect(COMPLETENESS).toContain(
      "v_eff := 'greatest(c.last_verified_at, rv.completeness_visited_at)';",
    );
    expect(TRUST).toContain("v_eff := 'greatest(c.last_verified_at, rv.trust_visited_at)';");
  });

  it('stamps every examined row in the side table and never writes cities', () => {
    expect(COMPLETENESS).toContain('FROM unnest(v_ids) AS u(id)');
    expect(TRUST).toContain(
      'INSERT INTO public.city_recompute_visits AS rv (city_id, trust_visited_at)',
    );
    expect(sql).not.toMatch(/update\s+public\.cities/i);
  });

  it('reports the backlog through the same stamp, so `examined` can fall', () => {
    for (const body of [COMPLETENESS, TRUST]) {
      expect(body).toContain("'SELECT count(*) INTO v_examined'");
      expect(body).toContain(
        "E'FROM public.cities c\\n  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\\n'",
      );
    }
  });

  it('re-opens a row for trust when its completeness changed after trust last visited it', () => {
    expect(COMPLETENESS).toContain('CASE WHEN u.id = ANY(v_changed_ids) THEN v_started_at END');
    expect(PATCH).toContain(
      'OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at)',
    );
  });
});

describe('gap 2: the self-closing trust arms ignore the window', () => {
  it('refuses to patch unless all three arms are present', () => {
    expect(TRUST).toContain("position('FILLABLE-GAP ARM' in v_where) = 0");
    expect(TRUST).toContain("position('THIN-PAGE ARM' in v_where) = 0");
    expect(TRUST).toContain("position('GHOST-REGAINED ARM' in v_where) = 0");
  });

  it('derives the armed set from the live WHERE without the window and without the base arms', () => {
    expect(TRUST).toContain("pg_temp.patch_once(v_where, v_window, '', 'armed window line')");
    expect(TRUST).toContain("'AND (p_force', 'AND (false'");
    expect(TRUST).toContain("'OR c.last_verified_at IS NULL', 'OR false'");
    expect(TRUST).toContain("'OR c.updated_at > c.last_verified_at', 'OR false'");
    expect(TRUST).toContain("position('v_hi' in v_armed) > 0");
  });

  it('selects the armed rows before the window rows', () => {
    const armed = TRUST.indexOf('v_armed_n := cardinality(v_ids);');
    const window = TRUST.indexOf('SELECT v_ids || coalesce(array_agg(c.id)');
    expect(armed).toBeGreaterThan(-1);
    expect(window).toBeGreaterThan(armed);
    expect(TRUST).toContain("E'      AND c.id <> ALL(v_ids);\\n'");
    expect(TRUST).toContain("'batch',v_batch,'armed',v_armed_n) WHERE id=v_run_id;");
  });
});

describe('end state', () => {
  it('the visit table is not readable by anon or authenticated', () => {
    expect(sql).toContain(
      'revoke all on table public.city_recompute_visits from public, anon, authenticated;',
    );
    expect(VERIFY).toContain(
      "has_table_privilege('anon', 'public.city_recompute_visits', 'select')",
    );
  });

  it('asserts the arms survived and raises when they did not', () => {
    expect(VERIFY).toContain(
      "raise exception 'run_city_trust_recompute lost a scope arm in the window-gap patch';",
    );
    expect(VERIFY).toContain("v_def not ilike '%v_armed_n := cardinality(v_ids)%'");
    expect(VERIFY).not.toMatch(/where false|if \(?false\)? then/i);
  });
});

describe('city_recompute_signals sentinel', () => {
  const NOW = Date.parse('2026-12-13T12:00:00Z');
  const job = (over: Record<string, unknown> = {}) => ({
    enabled: true,
    has_visit_stamp: true,
    has_armed: true,
    last_success_at: '2026-12-13T11:00:00Z',
    errors_24h: 0,
    examined_now: 900,
    examined_24h_before: 4000,
    ...over,
  });
  const healthy = (over: Record<string, unknown> = {}) => ({
    probe_ok: true,
    ghost_with_content: 0,
    jobs: { city_completeness_recompute: job(), city_trust_recompute: job() },
    ...over,
  });

  it('the function reads the run summaries and the ghost-regained condition', () => {
    const fn = sql.slice(
      sql.indexOf('create or replace function public.city_recompute_signals'),
      sql.indexOf('do $verify$'),
    );
    expect(fn).toContain(
      "position('city_recompute_visits' in regexp_replace(p.prosrc, '--[^' || chr(10) || ']*', '', 'g')) > 0",
    );
    expect(fn).toContain(
      "position('v_armed_n' in regexp_replace(p.prosrc, '--[^' || chr(10) || ']*', '', 'g')) > 0",
    );
    expect(fn).toContain("interval '24 hours'");
    expect(fn).toContain("c.shell_status = 'ghost'");
    expect(fn).toContain('v.updated_at < t.at');
    expect(fn).toContain(
      'revoke all on function public.city_recompute_signals() from public, anon, authenticated;',
    );
  });

  it('passes a healthy, draining state', () => {
    expect(cityRecomputeProblems(healthy(), NOW)).toEqual({ errors: [], warnings: [] });
  });

  it('fails a disabled job, a stale job and a job with no success', () => {
    const r = cityRecomputeProblems(
      healthy({
        jobs: {
          city_completeness_recompute: job({ last_success_at: '2026-12-13T04:00:00Z' }),
          city_trust_recompute: job({ enabled: false, last_success_at: null }),
        },
      }),
      NOW,
    );
    expect(r.errors.join('\n')).toContain('city_trust_recompute is disabled');
    expect(r.errors.join('\n')).toContain('city_trust_recompute has no successful run');
    expect(r.errors.join('\n')).toContain('city_completeness_recompute last succeeded 8.0h ago');
  });

  it('fails when a body loses the visit stamp or the always-on arms', () => {
    const r = cityRecomputeProblems(
      healthy({
        jobs: {
          city_completeness_recompute: job({ has_visit_stamp: false }),
          city_trust_recompute: job({ has_armed: false }),
        },
      }),
      NOW,
    );
    expect(r.errors).toHaveLength(2);
  });

  it('fails on a ghost city left waiting, and only warns on a scope that is not draining', () => {
    const ghost = cityRecomputeProblems(healthy({ ghost_with_content: 3 }), NOW);
    expect(ghost.errors[0]).toContain('3 ghost');
    const stuck = cityRecomputeProblems(
      healthy({
        jobs: {
          city_completeness_recompute: job({ examined_now: 16000, examined_24h_before: 15000 }),
          city_trust_recompute: job({ examined_now: 1500, examined_24h_before: 1400 }),
        },
      }),
      NOW,
    );
    expect(stuck.errors).toEqual([]);
    expect(stuck.warnings).toHaveLength(1);
    expect(stuck.warnings[0]).toContain('city_completeness_recompute: scope is not draining');
  });

  it('treats a broken probe as an error, not a pass', () => {
    expect(cityRecomputeProblems(null, NOW).errors).toHaveLength(1);
    expect(cityRecomputeProblems({ jobs: {} }, NOW).errors).toHaveLength(1);
  });

  it('is wired into check-pipeline-health before the terminal exit', () => {
    const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');
    const call = health.indexOf('/rest/v1/rpc/city_recompute_signals');
    const exit = health.lastIndexOf('process.exit(1)');
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(exit);
    expect(health.slice(call, exit)).toContain(
      'const { errors, warnings } = cityRecomputeProblems(sig)',
    );
    expect(health.slice(call, exit)).toContain('if (errors.length) FAILED = true');
  });
});
