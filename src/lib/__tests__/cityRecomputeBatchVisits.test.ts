import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards `99991797065366`, which gives run_city_completeness_recompute and
// run_city_trust_recompute a per-run cap and a per-row visit cursor. Without it each run was one
// statement over the whole scope (16,257 of 18,697 cities on 2026-12-12), timed out in the
// spine-sync fan-out every night from 2026-12-05, and rolled back, so the scope never shrank.
//
// Assertions run over SQL with LINE-LEADING comments stripped: the header quotes the anchors,
// the arm names and the rejected designs, so an unstripped `toContain` passes against a file
// whose executable statement was deleted.
const MIGRATION = '99991797065366_city_recompute_batch_visits.sql';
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
const REGISTRY = region('update public.admin_automations', 'do $verify$');
const VERIFY = region('do $verify$');

describe('both recomputes are patched from the live body, not restated', () => {
  it('never restates either function', () => {
    expect(sql).not.toMatch(
      /create\s+or\s+replace\s+function\s+public\.run_city_(trust|completeness)_recompute/i,
    );
    expect(PATCH).toMatch(/execute v_out;[\s\S]*execute v_out;/);
  });

  it('refuses an anchor that is missing or repeated', () => {
    const helper = region('create or replace function pg_temp.patch_once', '$f$;');
    expect(helper).toContain('if v_n is distinct from 1 then');
    expect(helper).toContain('raise exception');
  });

  it('refuses a no-op patch and is idempotent on a rebuild', () => {
    expect(PATCH.match(/if v_out = v_src then/g)?.length).toBe(2);
    expect(PATCH.match(/position\('city_recompute_visits' in v_src\) > 0/g)?.length).toBe(2);
  });

  it('rewrites exactly the three base arms to the effective visit stamp', () => {
    const helper = region('create or replace function pg_temp.eff_arms', '$f$;');
    expect(helper).toContain('if v_n <> 3 then');
    expect(helper).toContain("format('greatest(c.last_verified_at, rv.%s)', p_col)");
  });
});

describe('the batch', () => {
  it('caps both functions and reads the scope from the batch', () => {
    for (const body of [COMPLETENESS, TRUST]) {
      expect(body).toContain("E'  v_cap           int := 1500;\\n'");
      expect(body).toContain("'    WHERE c.id = ANY(v_ids)'");
      expect(body).toMatch(/LIMIT (v_cap|greatest\(v_cap - cardinality\(v_ids\), 0\))/);
    }
  });

  it('orders the base arms by oldest visit, so successive runs cover different rows', () => {
    expect(COMPLETENESS).toContain(
      "v_eff := 'greatest(c.last_verified_at, rv.completeness_visited_at)';",
    );
    expect(TRUST).toContain("v_eff := 'greatest(c.last_verified_at, rv.trust_visited_at)';");
    expect(COMPLETENESS).toContain('ORDER BY %s ASC NULLS FIRST, c.id');
    expect(TRUST).toContain('ORDER BY %s ASC NULLS FIRST, c.id');
  });

  it('stamps every examined row in the side table, never in cities', () => {
    expect(COMPLETENESS).toContain('INSERT INTO public.city_recompute_visits AS rv');
    expect(COMPLETENESS).toContain('FROM unnest(v_ids) AS u(id)');
    expect(TRUST).toContain(
      'INSERT INTO public.city_recompute_visits AS rv (city_id, trust_visited_at)',
    );
    expect(TRUST).toContain('SELECT u.id, v_started_at FROM unnest(v_ids) AS u(id)');
    // A write to cities on an unchanged row fans out through trg_sync_geo_spine.
    expect(sql).not.toMatch(/update\s+public\.cities/i);
  });

  it('reports the backlog through the same effective stamp, so `examined` can fall', () => {
    for (const body of [COMPLETENESS, TRUST]) {
      expect(body).toContain("'SELECT count(*) INTO v_examined'");
      expect(body).toContain(
        "E'FROM public.cities c\\n  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\\n'",
      );
      expect(body).toContain("'batch',v_batch,'cap',v_cap) WHERE id=v_run_id;");
    }
  });
});

describe('the trust scope arms', () => {
  it('refuses to patch unless all three self-closing arms are present', () => {
    expect(TRUST).toContain("position('FILLABLE-GAP ARM' in v_where) = 0");
    expect(TRUST).toContain("position('THIN-PAGE ARM' in v_where) = 0");
    expect(TRUST).toContain("position('GHOST-REGAINED ARM' in v_where) = 0");
    expect(TRUST).toContain(
      "raise exception 'trust scope WHERE is missing an arm; refusing to patch';",
    );
  });

  it('takes rows a self-closing arm selects FIRST, ahead of the visit order', () => {
    // The armed set is the live WHERE with p_force and the three base arms set to false.
    expect(TRUST).toContain("'AND (p_force', 'AND (false'");
    expect(TRUST).toContain("'OR c.last_verified_at IS NULL', 'OR false'");
    expect(TRUST).toContain("'OR c.updated_at > c.last_verified_at', 'OR false'");
    expect(TRUST).toContain("E'OR c.last_verified_at < now() - interval ''30 days''',");
    expect(TRUST).toContain("raise exception 'armed-only WHERE still reads last_verified_at';");
    const armed = TRUST.indexOf("INTO v_ids\\n'");
    const fill = TRUST.indexOf('SELECT v_ids || coalesce(array_agg(b.id)');
    expect(armed).toBeGreaterThan(-1);
    expect(fill).toBeGreaterThan(armed);
    expect(TRUST).toContain("E'      AND c.id <> ALL(v_ids)\\n'");
  });

  it('re-opens a row whose completeness changed after trust last visited it', () => {
    expect(PATCH).toContain(
      'OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at)',
    );
    expect(COMPLETENESS).toContain('CASE WHEN u.id = ANY(v_changed_ids) THEN v_started_at END');
  });
});

describe('the visit table and the schedule', () => {
  it('is not readable by anon or authenticated', () => {
    expect(sql).toContain('alter table public.city_recompute_visits enable row level security;');
    expect(sql).toContain(
      'revoke all on table public.city_recompute_visits from public, anon, authenticated;',
    );
    expect(VERIFY).toContain(
      "has_table_privilege('anon', 'public.city_recompute_visits', 'select')",
    );
  });

  it('re-enables trust, resets its counter and recreates its cron outside the 03:2x burst', () => {
    expect(REGISTRY).toMatch(
      /set enabled = true,\s+consecutive_failures = 0,\s+schedule = '53 5,17 \* \* \*'\s+where slug = 'city_trust_recompute'/,
    );
    expect(REGISTRY).toContain("select cron.schedule('city_trust_recompute', '53 5,17 * * *',");
    expect(REGISTRY).toContain(
      "select cron.schedule('city_completeness_recompute', '30 3,15 * * *',",
    );
    // A human disable of completeness is kept; only its own failures are cleared.
    expect(REGISTRY).toContain("and (enabled or last_run_status in ('auto_paused', 'error'));");
  });

  it('asserts the end state and raises when it is not reached', () => {
    expect(VERIFY).toContain(
      "raise exception '% is not batched (cap / batch scope / visit stamp missing)', v_fn;",
    );
    expect(VERIFY).toContain(
      "raise exception 'run_city_trust_recompute lost a scope arm in the batch patch';",
    );
    expect(VERIFY).toContain("raise exception 'city_trust_recompute cron missing';");
    expect(VERIFY).toContain("raise exception 'city_trust_recompute not re-enabled';");
    // Soft on a missing registry row: the CI replay's schema snapshot has none, and a hard check
    // there aborts the replay for every later migration.
    expect(VERIFY).toContain(
      "if exists (select 1 from public.admin_automations where slug = 'city_trust_recompute')",
    );
    expect(VERIFY).not.toMatch(/where false|if \(?false\)? then/i);
  });
});
