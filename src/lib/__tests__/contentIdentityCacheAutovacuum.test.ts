/**
 * Guards 99991797932181_content_identity_cache_autovacuum.sql.
 *
 * `content_dedup_health` timed out every run from 2026-12-13 because
 * api_private.content_identity_cache had decayed to 27% all-visible
 * (relpages 29298 / relallvisible 7917), turning the Parallel Index Only Scan
 * on content_identity_cache_pkey into 63,837 heap fetches. Autovacuum never
 * fired because 50 + 0.2 * 199,147 = 39,879 dead tuples sat ABOVE the table's
 * steady 37,543, so the fix is the trigger, not the query.
 *
 * Assertions run over COMMENT-STRIPPED SQL: the migration's header quotes every
 * number and parameter name it sets, so an unstripped `toContain` passes with
 * the ALTER deleted.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION = '99991797932181_content_identity_cache_autovacuum.sql';
const RAW = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');

/** Drop line-leading `--` comments only; a mid-line `--` can sit inside a string. */
const SQL = RAW.split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const KEYS = [
  'autovacuum_vacuum_scale_factor',
  'autovacuum_analyze_scale_factor',
  'autovacuum_vacuum_insert_scale_factor',
] as const;

const alterStatement = () => {
  const i = SQL.indexOf('alter table');
  expect(i, 'the migration must still carry an ALTER TABLE').toBeGreaterThanOrEqual(0);
  return SQL.slice(i, SQL.indexOf(';', i));
};

describe('content_identity_cache autovacuum migration', () => {
  it('targets the cache table, not some other relation', () => {
    expect(alterStatement()).toMatch(/alter table\s+api_private\.content_identity_cache\s+set\s*\(/);
  });

  it.each(KEYS)('lowers %s to 0.02', (key) => {
    // Scoped to the ALTER: the header names every key, and the verify block
    // compares them as strings, so a file-wide match proves nothing.
    expect(alterStatement()).toMatch(new RegExp(`${key}\\s*=\\s*0\\.02(?!\\d)`));
  });

  it('does not loosen the factor past the measured ceiling', () => {
    // 0.05 was measured and rejected: ~10k updates between vacuums can leave
    // ~34% of pages non-all-visible, which is where the table already was.
    const values = [...alterStatement().matchAll(/autovacuum_\w+_scale_factor\s*=\s*([\d.]+)/g)].map(
      (m) => Number(m[1]),
    );
    expect(values.length, 'all three factors must be present').toBe(3);
    for (const v of values) expect(v).toBeLessThanOrEqual(0.02);
  });

  it('asserts every key it sets, so a partial SET cannot pass silently', () => {
    const verify = SQL.slice(SQL.indexOf('do $verify$'));
    for (const key of KEYS) expect(verify).toContain(`${key}=0.02`);
    // The loop must RAISE, not merely mention the keys.
    expect(verify).toMatch(/foreach\s+v_key\s+in\s+array[\s\S]*?raise exception\s+'P1 failed/);
  });

  it('still guards the index the fix exists to keep index-only', () => {
    const verify = SQL.slice(SQL.indexOf('do $verify$'));
    expect(verify).toContain('content_identity_cache_pkey');
    expect(verify).toMatch(/raise exception\s+'P3 failed/);
  });

  it('touches no function body — the previous three fixes of this class did', () => {
    // The earlier stale-VM thrashes were patched per-call-site with
    // `SET enable_indexonlyscan TO 'off'`. This one fixes the table instead, so
    // a later edit that reintroduces a function rewrite here is a scope change.
    expect(SQL).not.toMatch(/create\s+or\s+replace\s+function/i);
    expect(SQL).not.toMatch(/enable_indexonlyscan/i);
  });

  it('changes no data', () => {
    expect(SQL).not.toMatch(/\b(insert|update|delete|truncate)\s+(into|from|public\.|api_private\.)/i);
  });
});
