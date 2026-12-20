import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * observances_index() now reads a cache (99991797802235) so /events gets its
 * awareness-day chips before the event grid paints (they used to arrive
 * ~0.75 s later and push every card down 60px).
 *
 * The original function was SECURITY INVOKER so an anonymous reader's
 * linked_count excluded safety-gated events (99991795362017). The cache is
 * SECURITY DEFINER, so that rule now lives in the SQL: one copy per audience,
 * and the anonymous copy must filter gated events. These checks keep it there.
 */
const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991797802235_observances_index_cache.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const computeBody = sql.slice(
  sql.indexOf('create or replace function api_private.observances_index_compute'),
  sql.indexOf('revoke all on function api_private.observances_index_compute'),
);
const publicBody = sql.slice(
  sql.indexOf('create or replace function public.observances_index()'),
  sql.indexOf('grant execute on function public.observances_index()'),
);

describe('observances_index cache keeps the safety gate', () => {
  it('filters safety-gated events out of the anonymous count', () => {
    expect(computeBody).toMatch(/\(e\.safety_gated is false or p_signed_in\)/);
  });

  it('serves each reader only their own audience copy', () => {
    expect(publicBody).toMatch(/v_signed boolean := auth\.uid\(\) is not null/);
    expect(publicBody).toMatch(/where c\.signed_in = v_signed/);
    expect(publicBody).toMatch(/observances_index_compute\(v_signed\)/);
  });

  it('treats a cache from another day as stale (dates depend on current_date)', () => {
    expect(publicBody).toMatch(/computed_on = current_date/);
  });

  it('keeps the cache and its maintenance functions away from anon', () => {
    expect(sql).toMatch(
      /revoke all on api_private\.observances_index_cache, api_private\.observances_index_cache_state\s+from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /revoke all on function api_private\.observances_index_compute\(boolean\) from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /revoke all on function api_private\.refresh_observances_index_cache\(\) from public, anon, authenticated/,
    );
  });
});
