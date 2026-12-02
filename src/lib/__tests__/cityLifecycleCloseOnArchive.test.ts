import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991796077975_city_lifecycle_findings_close_on_archive.sql',
  ),
  'utf8',
)
  .replace(/^\s*--.*$/gm, '')
  .toLowerCase();
const fn = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('revoke all'));

describe('99991796077975: lifecycle findings close when the city is archived', () => {
  it('resolves only lifecycle findings of ghost or merged cities', () => {
    expect(fn).toContain(
      "r.review_type in ('city_lifecycle_unresolved', 'city_placeholder_exposed')",
    );
    expect(fn).toContain("c.shell_status in ('ghost', 'merged')");
    expect(fn).toContain("r.status = 'pending'");
  });
  it('writes the same resolution shape as the daily sync and logs an autonomy repair', () => {
    expect(fn).toContain("'resolution', 'quality_signal_cleared', 'resolved_automatically', true");
    expect(fn).toContain("'autonomy_city_lifecycle_archived'");
    expect(fn).not.toMatch(/update\s+public\.cities/);
  });
  it('is bounded, server-only, scheduled and asserts its own postcondition', () => {
    expect(fn).toContain('least(coalesce(p_limit, 1000), 5000)');
    expect(sql).toMatch(
      /revoke all on function api_private\.resolve_city_lifecycle_findings_for_archived\(integer\)\s+from public, anon, authenticated/,
    );
    expect(sql).toContain("cron.schedule('city_lifecycle_close_archived'");
    expect(sql).toContain("raise exception 'p1 failed");
  });
});
