import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/99991798119310_tag_glossary_coverage_signals.sql', 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const health = readFileSync('scripts/check-pipeline-health.mjs', 'utf8');

describe('tag glossary coverage signals (99991798119310)', () => {
  it('scopes legacy_tag_links to non-cover links, by an exactly-once patch that is executed', () => {
    expect(sql).toContain("role is distinct from ''cover''");
    expect(sql).toMatch(/not found exactly once/);
    expect(sql).toMatch(/execute replace\(v_src, v_from, v_to\)/);
  });

  it('is service_role only', () => {
    expect(sql).toMatch(/revoke all on function public\.tag_glossary_coverage_signals\(\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.tag_glossary_coverage_signals\(\) to service_role;/);
  });

  it('repoints checklist links by following merged_into_id to an ACTIVE target, never a frozen list', () => {
    const update = sql.slice(sql.indexOf('update public.kink_items'), sql.indexOf('do $verify$'));
    expect(update).toMatch(/m\.id = t\.merged_into_id and m\.status = 'active'/);
    expect(update).toMatch(/t\.status = 'merged'/);
    expect(update).not.toMatch(/'anal-fingering'/);
  });

  it('postconditions raise', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5']) expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
  });

  it('is wired into the nightly health check before the terminal exit', () => {
    const at = health.indexOf('rpc/tag_glossary_coverage_signals');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
