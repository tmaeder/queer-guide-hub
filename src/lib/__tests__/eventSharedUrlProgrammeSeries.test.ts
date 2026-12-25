import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798199010_event_shared_url_programme_series';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comment-stripped: the header names the pairs the rule refuses.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const pairsFn = sql.slice(sql.indexOf('create or replace function api_private.event_shared_url_pairs'), sql.indexOf('$$;'));
const close = sql.slice(sql.indexOf('update public.dedup_review_queue'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('event shared-URL dedup: programme items and series dates', () => {
  it('marks a row with a programme parent or a series key', () => {
    expect(pairsFn).toMatch(/\(e\.parent_event_id is not null or e\.series_key is not null\) prog/);
    expect(pairsFn).toMatch(/a\.prog or b\.prog prog/);
  });

  it('such a row pairs only with an identical row (same instant, same fingerprint)', () => {
    expect(pairsFn).toMatch(/where not \(prog and not \(coalesce\(same_start, false\) and fp = bfp\)\)\s+\) c/);
  });

  it('review still needs the same instant and different fingerprints', () => {
    expect(pairsFn).toMatch(/when k is null and same_start and coalesce\(venue_same, false\) and fp <> bfp\s+then 'review'/);
  });

  it('closes open programme-sibling pairs as rejected, not a new status', () => {
    expect(close).toMatch(/set status = 'rejected'/);
    expect(close).toMatch(/decision_kind = 'machine_distinct'/);
    expect(close).toMatch(/q\.status = 'open' and q\.source = 'event_shared_url_dedup'/);
    expect(close).toMatch(/e\.parent_event_id is not null\);/);
    expect(close).not.toMatch(/series_key/);
  });

  it('postconditions check the live function and the queue, and raise', () => {
    expect(verify).toMatch(/regexp_replace\(pg_get_functiondef\('api_private\.event_shared_url_pairs\(timestamptz, timestamptz\)'/);
    expect(verify).toMatch(/= 0 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/e\.parent_event_id is not null\)\) then\s+raise exception 'P2 failed/);
  });
});
