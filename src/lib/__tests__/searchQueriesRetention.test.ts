import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991797009011_search_queries_retention.sql',
  'utf8',
).replace(/--[^\n]*/g, '');

describe('search queries are deleted after 90 days', () => {
  it('adds a 90-day search_queries step to the nightly purge, patched in place', () => {
    expect(sql).toMatch(/pg_get_functiondef\('public\.run_privacy_retention_purge\(integer\)'/);
    expect(sql).toMatch(/delete from public\.search_queries/);
    expect(sql).toMatch(/created_at < now\(\) - interval ''90 days''/);
    expect(sql).not.toMatch(/create or replace function public\.run_privacy_retention_purge/);
  });

  it('reports the oldest search query so the health check can compare it with the rule', () => {
    expect(sql).toMatch(
      /'oldest_search_query', \(select min\(created_at\) from public\.search_queries\)/,
    );
    const lib = readFileSync('scripts/lib/privacy-retention.mjs', 'utf8');
    expect(lib).toContain("['oldest_search_query', 90, 'search_queries']");
  });
});
