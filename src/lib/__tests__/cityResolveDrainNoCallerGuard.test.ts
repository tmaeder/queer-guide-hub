import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `99991798281958_city_resolve_drain_drop_caller_distance_guard.sql` removes
 * the drain's own 30 km guard, now that city_resolve_or_create refuses far
 * name matches itself (99991798280818). Assertions read comment-stripped SQL.
 */
const SQL = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991798281958_city_resolve_drain_drop_caller_distance_guard.sql'),
  'utf8',
)
  .split('\n')
  .map((l) => l.replace(/^--.*$/, ''))
  .join('\n');

describe('drain drops its caller-side distance guard', () => {
  it('refuses to run unless the resolver already carries the guard', () => {
    const pre = SQL.indexOf("'name_match_too_far' in regexp_replace");
    const exec = SQL.indexOf("execute replace(d, block, '')");
    expect(pre).toBeGreaterThan(0);
    expect(exec).toBeGreaterThan(pre);
    expect(SQL.slice(pre, exec)).toMatch(/= 0 then\s+raise exception/);
  });

  it('removes exactly the guard block and nothing else', () => {
    expect(SQL).toMatch(/res\.reason {2}:= 'match_too_far';\s+END IF;\s+\$b\$;/);
    expect(SQL).toContain('distance-guard block not found exactly once');
    expect(SQL).not.toMatch(/create or replace function public\.run_city_resolve_drain/i);
  });

  it('verifies the guard is gone and the resolve and link steps remain', () => {
    expect(SQL).toMatch(/position\('match_too_far' in s\) > 0 or position\('> 30000' in s\) > 0 then\s+raise exception 'P1 failed/);
    expect(SQL).toMatch(/position\('UPDATE public\.venues v' in s\) = 0 then\s+raise exception 'P2 failed/);
  });
});
