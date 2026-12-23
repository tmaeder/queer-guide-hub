import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991798053408: adult/sensitive tags reach tag pages through the
// catalogue matcher only with a reviewed assignment. Assertions run on
// comment-stripped SQL because the header quotes the defect.
const MIGRATION = '99991798053408_catalogue_tag_links_restricted_need_assignment';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const health = readFileSync(
  resolve(__dirname, '../../../scripts/check-pipeline-health.mjs'),
  'utf8',
);

const between = (from: string, to: string) => {
  const a = sql.indexOf(from);
  const b = sql.indexOf(to, a + from.length);
  expect(a).toBeGreaterThanOrEqual(0);
  expect(b).toBeGreaterThan(a);
  return sql.slice(a, b);
};

describe('catalogue tag links: restricted tags need an assignment', () => {
  const helper = between('function api_private.catalogue_tag_link_allowed', '$$;');

  it('the helper treats adult, sensitive and review-required tags as restricted', () => {
    expect(helper).toMatch(/t\.is_adult or t\.is_sensitive/);
    expect(helper).toMatch(/require_assignment_review\}' = 'true'/);
    expect(helper).toMatch(
      /from public\.unified_tag_assignments a\s+where a\.tag_id = p_tag_id and a\.entity_id = p_entity_id/,
    );
    expect(helper).toMatch(
      /publication_role = 'entity_redirect'\s+and t\.canonical_entity_id = p_entity_id/,
    );
    // A restricted tag must be refused unless an escape holds: the first arm is a NOT EXISTS.
    expect(helper).toMatch(/select not exists \(/);
  });

  it('patches explicit_evidence exactly once and refuses an ambiguous anchor', () => {
    const patch = between('do $patch$', '$patch$;');
    expect(patch).toContain('and api_private.catalogue_tag_link_allowed(s.entity_id,v.id)');
    expect(patch).toMatch(
      /<> 1 then\s+raise exception 'explicit_evidence anchor not found exactly once'/,
    );
    expect(patch).toMatch(/execute replace\(v_src, v_from, v_to\)/);
  });

  it('retracts existing links through the same helper', () => {
    const retract = between('with bad as materialized', 'from bad b');
    expect(retract).toMatch(/not api_private\.catalogue_tag_link_allowed\(c\.entity_id, l\.id\)/);
    expect(retract).toMatch(/where api_private\.catalogue_tag_link_allowed\(c\.entity_id, l\)/);
  });

  it('the sentinel is service_role only and in the snapshot rotation', () => {
    expect(sql).toMatch(
      /revoke all on function public\.catalogue_tag_link_signals\(\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.catalogue_tag_link_signals\(\) to service_role;/,
    );
    expect(sql).toMatch(/v \|\| 'catalogue_tag_link_signals'::text/);
  });

  it('the postcondition raises on any remaining restricted link', () => {
    const verify = between('do $verify$', '$verify$;');
    expect(verify).toMatch(
      /restricted_unassigned_links'\)::int <> 0 then\s+raise exception 'P3 failed/,
    );
    expect(verify).toMatch(
      /matcher_gated'\)::boolean is not true then\s+raise exception 'P2 failed/,
    );
    expect(verify).not.toMatch(/where false|if \(?false/i);
  });

  it('check-pipeline-health fails on a restricted link, before the terminal exit', () => {
    const call = health.indexOf('/rest/v1/rpc/catalogue_tag_link_signals');
    expect(call).toBeGreaterThan(0);
    const section = health.slice(call, health.indexOf('// ── Email event dead-letter queue', call));
    expect(section).toMatch(
      /Number\(s\.restricted_unassigned_links\) > 0\) \{\s+console\.error\([^\n]+\)\s+FAILED = true/,
    );
    expect(section).toMatch(
      /s\.matcher_gated !== true\) \{\s+console\.error\([^\n]+\)\s+FAILED = true/,
    );
    expect(call).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
