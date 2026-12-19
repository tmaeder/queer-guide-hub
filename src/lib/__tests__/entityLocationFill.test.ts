import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Guards 99991797665149_entity_location_fill.sql. Assertions run over comment-stripped
// SQL, because the header quotes most of what is asserted.

const MIGRATION = '99991797665149_entity_location_fill.sql';
const sql = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8')
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const fn = sql.slice(
  sql.indexOf('create or replace function public.run_entity_location_fill'),
  sql.indexOf('$fn$;'),
);

describe('entity location fill', () => {
  it('never writes coordinates to a venue (no city-centroid coordinates)', () => {
    // The venues branch of the candidate set carries no linked-venue coordinates,
    // so the only coordinate source (the linked venue) is null for venues.
    const venues = fn.slice(fn.indexOf("select 'venues'"), fn.indexOf("select 'organizations'"));
    expect(venues).toMatch(/nullif\(btrim\(v\.address\),''\),\s*null, null, null, null,/);
    expect(fn).not.toMatch(/c\.latitude[^;]*into v_lat/);
  });

  it('resolves cities only through the guarded resolver and rejects far matches', () => {
    expect(fn).toContain('public.city_resolve_or_create(');
    expect(fn).toMatch(/haversine_m\(v_lat, v_lng, c\.latitude, c\.longitude\) > 50000(?!\d)/);
  });

  it('isolates each row so one refused UPDATE cannot abort the batch', () => {
    expect(fn).toMatch(/exception when others then\s+insert into public\.entity_location_fill_skip/);
  });

  it('only fills empty columns', () => {
    for (const col of ['latitude', 'city_id', 'country_id', 'timezone']) {
      expect(fn).toMatch(new RegExp(`${col}\\s*= coalesce\\(${col},`));
    }
  });

  it('patches guard C into run_event_city_link and re-enables it', () => {
    expect(sql).toMatch(/> 100000\) then\\n'\s*\|\| E'\s*v_block := true;/);
    expect(sql).toMatch(/set enabled = true, consecutive_failures = 0[\s\S]*where slug = 'event_city_link'/);
  });

  it('stays under the cron ceiling: 50 rows every 5 minutes', () => {
    expect(sql).toContain("cron.schedule('entity_location_fill', '*/5 * * * *', $c$SELECT public.run_entity_location_fill(50)$c$)");
  });
});
