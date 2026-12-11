import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Seeded groups carried invented member counts (23, 19, 16 ...) with no
// membership rows behind them.
const MIGRATION = '99991796972952_community_groups_member_count_backfill';
const sql = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

describe('community_groups member_count backfill', () => {
  it('recomputes the count from group_memberships, for every group', () => {
    expect(sql).toMatch(/update public\.community_groups g\s+set member_count = m\.n/);
    expect(sql).toMatch(
      /count\(\*\)::int from public\.group_memberships gm where gm\.group_id = g2\.id/,
    );
    // No filter that would leave some groups stale.
    expect(sql).not.toMatch(/where g2\./);
  });

  it('asserts no group still disagrees, and raises if one does', () => {
    expect(sql).toMatch(/if v_bad <> 0 then\s+raise exception/);
  });
});
