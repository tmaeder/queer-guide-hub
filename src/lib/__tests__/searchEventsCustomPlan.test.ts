import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/99991798012213_search_events_custom_plan_and_cities_hub_idx.sql',
  ),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .toLowerCase();

describe('search_events custom plan + cities hub index', () => {
  it('plans each call with the real parameter values', () => {
    // A generic plan read ~18.7k buffers for Berlin (3.15 s, over the anon 3 s
    // limit); the custom plan reads ~560.
    expect(sql).toMatch(/language plpgsql/);
    expect(sql).toMatch(/set plan_cache_mode to 'force_custom_plan'/);
    expect(sql).toMatch(/#variable_conflict use_column/);
    expect(sql).toMatch(/return query\s+with filtered as/);
  });

  it('keeps the live review_status filter', () => {
    expect(sql).toContain("coalesce(e.review_status, 'approved') not in");
  });

  it('indexes exactly the nearby-cities predicate', () => {
    expect(sql).toMatch(
      /create index if not exists cities_hub_coords_idx\s+on public\.cities \(id\)\s+where duplicate_of_id is null\s+and \(is_major_city or is_capital\)\s+and latitude is not null\s+and longitude is not null/,
    );
  });
});
