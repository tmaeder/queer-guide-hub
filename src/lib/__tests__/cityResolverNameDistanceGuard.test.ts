import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `99991798280818_city_resolver_name_match_distance_guard.sql` refuses a NAME
 * match (arms c-g of city_resolve_or_create) whose city sits more than 30 km
 * from the caller's coordinates. Repro: 'Augst' (Basel-Landschaft) matched
 * Aeugst am Albis (Zurich) by alias, 65 km away, because the only coordinate
 * test was city_location_evidence_matches' 500 km bound.
 *
 * Assertions run over comment-stripped SQL: the header quotes the bound and
 * the arm names.
 */
const SQL = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991798280818_city_resolver_name_match_distance_guard.sql'),
  'utf8',
)
  .split('\n')
  .map((l) => l.replace(/^\s*--.*$/, ''))
  .join('\n');

const guard = SQL.slice(SQL.indexOf('guard constant text'), SQL.indexOf('$g$;'));

describe('city resolver name-match distance guard', () => {
  it('guards every name arm and no identity arm', () => {
    for (const arm of ['canonical_key', 'name_country', 'name_normalized', 'alias', 'postal_code']) {
      expect(guard).toContain(`'${arm}'`);
    }
    expect(guard).not.toMatch(/'qid'|'source_key'/);
  });

  it('refuses beyond 30 km and never creates', () => {
    expect(guard).toMatch(/IF v_name_dm > 30000 THEN\s+RETURN QUERY SELECT NULL::uuid, 'refused'/);
    expect(guard).toContain("'name_match_too_far'");
    expect(guard).not.toMatch(/INSERT/i);
  });

  it('does not veto when the caller has no coordinates', () => {
    expect(guard).toContain('AND p_lat IS NOT NULL AND p_lng IS NOT NULL');
  });

  it('patches exactly once instead of restating the function', () => {
    expect(SQL).not.toMatch(/create or replace function public\.city_resolve_or_create/i);
    expect(SQL).toContain('not found exactly once');
    expect(SQL).toMatch(/execute d;/);
  });

  it('verifies with a data-derived far alias probe, not one named place', () => {
    const verify = SQL.slice(SQL.indexOf('do $verify$'));
    expect(verify).toMatch(/between 60000 and 200000/);
    expect(verify).toMatch(/r\.reason is distinct from 'name_match_too_far' then\s+raise exception 'P2 failed/);
    expect(verify).not.toContain("'Augst'");
  });
});
