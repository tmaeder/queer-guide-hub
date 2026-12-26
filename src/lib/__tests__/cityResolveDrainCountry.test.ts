import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (s: string) => s.replace(/^\s*--.*$/gm, '').replace(/^\s*\/\/.*$/gm, '');
const sql = strip(
  readFileSync('supabase/migrations/99991798237543_city_resolve_drain_country_from_coords.sql', 'utf8'),
);
const drain = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.run_city_resolve_drain'), sql.indexOf('$function$;'));
const oneshot = sql.slice(sql.indexOf('do $oneshot$'), sql.indexOf('end $oneshot$'));
const fn = strip(readFileSync('supabase/functions/backfill-venue-cities/index.ts', 'utf8'));

describe('city_resolve_queue producer', () => {
  it('passes the country and the venue id into city_resolve_enqueue', () => {
    const call = fn.slice(fn.indexOf("rpc('city_resolve_enqueue'")).slice(0, 400);
    expect(call).toMatch(/p_country_id:\s*countryId/);
    expect(call).toMatch(/p_requester_ref:\s*venueId/);
  });

  it('every venue call site hands matchCity its venue id', () => {
    const venueCalls = fn
      .split('matchCity(supabase,')
      .slice(1)
      .map((s) => s.slice(0, s.indexOf('\n', s.indexOf("geocode'"))));
    expect(venueCalls.length).toBe(4);
    expect(venueCalls.filter((c) => c.includes('venue.id')).length).toBe(3);
    expect(venueCalls.filter((c) => c.includes('eventCoords'))[0]).not.toContain('venue.id');
  });
});

describe('run_city_resolve_drain', () => {
  it('takes the country from hint, then the venue, then contained coordinates', () => {
    const hint = drain.indexOf('v_country  := r.country_hint_id');
    const venue = drain.indexOf('SELECT v.country_id INTO v_country');
    const coords = drain.indexOf("WHERE g.match_kind = 'contains'");
    expect(hint).toBeGreaterThan(0);
    expect(venue).toBeGreaterThan(hint);
    expect(coords).toBeGreaterThan(venue);
  });

  it('closes rows it cannot decide instead of retrying them', () => {
    expect(drain).toMatch(/IF v_country IS NULL THEN\s+UPDATE public\.city_resolve_queue\s+SET state = 'closed'/);
    expect(drain).toContain("'missing_input:no_country'");
  });

  it('never creates cities for venue rows', () => {
    expect(drain).toMatch(
      /p_allow_create\s*=>\s*\(r\.personality_id IS NOT NULL OR coalesce\(r\.requester, 'personality'\) = 'personality'\)/,
    );
  });

  it('refuses a match 30 km from the row before linking anything', () => {
    const guard = drain.search(/> 30000(?!\d)/);
    const link = drain.indexOf('UPDATE public.venues v');
    expect(guard).toBeGreaterThan(0);
    expect(link).toBeGreaterThan(guard);
    expect(drain).toMatch(/WHERE v\.id = r\.requester_ref AND v\.city_id IS NULL/);
  });
});

describe('one-shot resolution', () => {
  it('uses the venue country, not the coordinate polygon', () => {
    expect(oneshot).toMatch(/p_country_id => r\.cid/);
    expect(oneshot).not.toContain('geo_country_at');
  });

  it('guards matches by distance and never fills a venue that has a city', () => {
    expect(oneshot).toMatch(/> 30000(?!\d)/);
    expect(oneshot).toMatch(/update public\.venues set city_id = v_city where id = r\.vid and city_id is null/);
  });

  it('closes venue rows nobody is waiting for, without deleting them', () => {
    expect(oneshot).toContain("last_error = 'no_venue_waiting'");
    expect(sql).not.toMatch(/delete from public\.city_resolve_queue/i);
  });
});

it('dead-drain sentinel ages pending rows by last touch', () => {
  expect(sql).toContain("v_new text := E'now() - min(updated_at))");
});
