import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The partial index only helps while its predicate matches the selector in
// backfill-venue-cities' forward mode. If the selector changes and the index
// does not, the planner goes back to walking venues_pkey (10.6 s, over the 8 s
// PostgREST ceiling) and venue_geocode_forward starts failing again.

const root = join(__dirname, '..', '..', '..');
const MIGRATION = '99991797063136_venues_forward_geocode_pending_index.sql';
const sql = readFileSync(join(root, 'supabase/migrations', MIGRATION), 'utf8');
const fn = readFileSync(join(root, 'supabase/functions/backfill-venue-cities/index.ts'), 'utf8');

const strip = (s: string) => s.replace(/^\s*--.*$/gm, '');

function forwardSelector(): string {
  const start = fn.indexOf('async function processForward(');
  expect(start).toBeGreaterThan(-1);
  const body = fn.slice(start);
  const sel = body.indexOf(".from('venues')");
  const end = body.indexOf('.limit(', sel);
  expect(sel).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(sel);
  return body.slice(sel, end);
}

describe('venues_forward_geocode_pending_idx', () => {
  it('the forward selector still filters exactly what the index covers', () => {
    const s = forwardSelector();
    expect(s).toContain(".is('duplicate_of_id', null)");
    expect(s).toContain(".or('latitude.is.null,longitude.is.null')");
    expect(s).toContain(".not('address', 'is', null)");
    expect(s).toContain(".neq('address', '')");
    expect(s).toContain(".or('geocode_attempted.is.null,geocode_attempted.eq.false')");
    expect(s).toContain(".order('id')");
  });

  it('the index predicate carries every clause of the selector', () => {
    const body = strip(sql);
    const create = body.slice(body.indexOf('create index'), body.indexOf('exit;'));
    expect(create).toMatch(/on public\.venues \(id\)/);
    expect(create).toMatch(/duplicate_of_id is null/);
    expect(create).toMatch(/\(latitude is null or longitude is null\)/);
    expect(create).toMatch(/address is not null/);
    expect(create).toMatch(/address <> ''/);
    expect(create).toMatch(/\(geocode_attempted is null or geocode_attempted = false\)/);
  });

  it('waits for its lock in bounded retries instead of blocking venue writes', () => {
    const body = strip(sql);
    expect(body).toMatch(/set local lock_timeout = '2s'/);
    expect(body).toMatch(/exception when lock_not_available then/);
    expect(body).toMatch(/raise exception 'venues_forward_geocode_pending_idx was not created'/);
  });
});
