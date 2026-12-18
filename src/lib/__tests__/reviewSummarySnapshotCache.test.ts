import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991797584395_review_summary_snapshot_cache.sql'),
  'utf8',
);
// Comment-stripped and cut before the verify block, which greps for the same names.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const patchTo = statements.slice(statements.indexOf('v_to :='), statements.indexOf('if (length'));
const wrapper = statements.slice(
  statements.indexOf('create or replace function api_private.get_admin_review_grouped_summary()'),
  statements.indexOf('create or replace function api_private.refresh_review_summary_cache()'),
);

describe('review summary snapshot cache', () => {
  it('computes the grouped summary from the snapshot, never the live grouped view', () => {
    expect(patchTo).toContain('from api_private.review_grouped_snapshot_rows w');
    expect(patchTo).toContain('w.needs_human needs_input');
    expect(patchTo).not.toContain('admin_review_grouped_worklist');
    expect(patchTo).not.toContain('admin_review_needs_human(');
  });

  it('serves a fresh per-role cache row and computes on a miss', () => {
    expect(wrapper).toContain("kind='grouped' and role_key=v_key");
    expect(wrapper).toMatch(/computed_at > now\(\) - interval '5 minutes'/);
    expect(wrapper).toContain('return api_private.compute_review_grouped_summary();');
  });

  it('keeps the staff check: a null role key never reads the cache', () => {
    expect(wrapper).toMatch(/if v_key is not null then\s+select result into v_cached/);
  });

  it('refreshes on a schedule and is internal-only', () => {
    expect(statements).toContain("'*/2 * * * *'");
    expect(statements).toMatch(
      /if auth\.uid\(\) is not null then raise exception 'Internal actor required'/,
    );
    expect(statements).toMatch(
      /revoke all on function api_private\.refresh_review_summary_cache\(\) from public, anon, authenticated, service_role/,
    );
  });
});
