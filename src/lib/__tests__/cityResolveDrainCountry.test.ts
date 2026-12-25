import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (s: string) => s.replace(/^\s*--.*$/gm, '').replace(/\/\/.*$/gm, '');
const sql = strip(
  readFileSync('supabase/migrations/99991798228455_city_resolve_drain_country_from_coords.sql', 'utf8'),
);
const fn = strip(readFileSync('supabase/functions/backfill-venue-cities/index.ts', 'utf8'));

describe('city_resolve_queue: venue rows carry a country', () => {
  it('producer passes the country into city_resolve_enqueue', () => {
    const call = fn.slice(fn.indexOf("rpc('city_resolve_enqueue'"));
    expect(call.slice(0, 300)).toMatch(/p_country_id:\s*countryId/);
  });

  it('drain derives the country from coordinates when the row has none', () => {
    expect(sql).toMatch(/coalesce\(r\.country_hint_id,\s*\(select c\.id from public\.geo_country_at\(r\.latitude, r\.longitude\)/);
  });

  it('drain never creates cities for non-personality requesters', () => {
    expect(sql).toMatch(
      /p_allow_create\s*=>\s*\(r\.personality_id is not null or coalesce\(r\.requester, 'personality'\) = 'personality'\)/,
    );
  });

  it('dead-drain sentinel ages pending rows by last touch, not creation', () => {
    expect(sql).toContain("v_new text := E'now() - min(updated_at))");
    expect(sql).toMatch(/raise exception 'P4 failed/);
  });

  it('requeues only the parked no_country rows that have coordinates', () => {
    const upd = sql.slice(sql.indexOf('update public.city_resolve_queue'));
    expect(upd.slice(0, 300)).toMatch(/state = 'data_unavailable'\s+and last_error = 'no_country'\s+and latitude is not null/);
  });
});
