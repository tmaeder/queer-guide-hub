import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797175971_nightly_cron_timeout_repairs.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
// The header quotes the defects; assert against code only.
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');

const between = (start: string, end: string) => {
  const from = sql.indexOf(start);
  const to = sql.indexOf(end, from + start.length);
  expect(from, `missing ${start}`).toBeGreaterThan(-1);
  expect(to, `missing ${end}`).toBeGreaterThan(from);
  return sql.slice(from, to);
};

describe('nightly cron timeout repairs', () => {
  it('indexes the FK columns the purge and retention cascades look up', () => {
    expect(sql).toMatch(/on public\.runtime_jobs \(automation_run_id\)/);
    expect(sql).toMatch(/on public\.outxout_sync_entities \(staging_id\)/);
    expect(sql).toMatch(/on public\.prideplaces_scan_work \(staging_id\)/);
    // Byte-identical to the ref CTE predicate, or the planner cannot use it.
    expect(sql).toContain(
      "on public.event_sources (event_id)\n  where ((payload -> 'normalized') -> 'metadata') ? 'parent_ref'",
    );
  });

  it('keeps the previous cluster snapshot while the fingerprint cache is incomplete', () => {
    const fn = between(
      'create or replace function public.run_event_quality_cluster_refresh()',
      '$function$;',
    );
    const warming = fn.indexOf("'warming', true");
    expect(warming).toBeGreaterThan(-1);
    expect(fn).toMatch(/if v_backlog > 0 then\s+return/);
    // The early return must come before any cluster table is touched.
    expect(warming).toBeLessThan(
      fn.indexOf('delete from public.event_quality_description_clusters'),
    );
    expect(warming).toBeLessThan(fn.indexOf('delete from public.event_quality_image_clusters'));
    // Regexes only run for events whose description md5 changed.
    expect(fn).toMatch(/c\.description_md5 is distinct from r\.description_md5/);
    expect(fn).toMatch(/from _stale order by id limit \d+/);
  });

  it('does not rewrite unchanged brands', () => {
    const fn = between(
      'create or replace function public.marketplace_register_brands()',
      '$function$;',
    );
    expect(fn).toMatch(/updated_at\s+= now\(\)\s+WHERE \(/);
    expect(fn).toMatch(/IS DISTINCT FROM/);
  });

  it('scans stale venues once and flags a bounded batch', () => {
    const fn = between('create or replace function public.run_detect_stale_venues(', '$function$;');
    expect(fn.match(/from public\.venue_sources vs/g)).toHaveLength(1);
    expect(fn).toMatch(/v_ids\[1:greatest\(p_batch, 0\)\]/);
    expect(sql).toContain('SELECT public.run_detect_stale_venues(180, 150);');
  });

  it('lets the scorecard reuse the run profile instead of recomputing it', () => {
    expect(sql).toContain("to_regclass(''pg_temp._cq_profile'')");
    expect(sql).toMatch(/regexp_count\(v_run, v_pat\) = 1/);
  });

  it('re-enables only rows that are still auto-paused, and reschedules them', () => {
    const enable = between('set enabled = true', ';');
    expect(enable).toContain("lifecycle_state = 'auto_paused'");
    expect(sql).toContain("perform cron.schedule(r.action->>'jobname', r.schedule, v_cmd)");
    expect(sql).toContain(
      "public.admin_automation_effective_command(r.slug, r.action->>'command')",
    );
  });

  it('fails the push when a re-enabled row has no live cron or the old budget survives', () => {
    for (const p of ['P1 failed', 'P2 failed', 'P3 failed', 'P4 failed', 'P5 failed']) {
      expect(sql).toMatch(new RegExp(`raise exception '${p}`));
    }
  });
});
