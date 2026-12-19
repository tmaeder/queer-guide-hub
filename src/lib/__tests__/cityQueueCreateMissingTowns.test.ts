import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261219160208: eleven towns are created through
 * city_resolve_or_create with their Wikidata identifier, and only the venues
 * still on their placeholder shell move to them. Comment lines are stripped so
 * the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261219160208_city_queue_create_missing_towns.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const towns = sql.slice(sql.indexOf('do $towns$'), sql.indexOf('end $towns$;'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('city queue: missing towns', () => {
  it('creates towns only through the resolver, never by inserting cities', () => {
    expect(sql).not.toMatch(/insert into public\.cities/i);
    expect(towns).toContain(
      'public.city_resolve_or_create(r.name, r.country_id, r.cc, r.region, r.lat, r.lng, r.qid,',
    );
    expect((towns.match(/'Q\d+', array\[/g) ?? []).length).toBe(11);
  });

  it('respects a resolver refusal instead of forcing a town', () => {
    expect(towns).toMatch(/if v_city is null then\s+raise notice[^;]+;\s+continue;/);
    expect(sql).not.toContain('Q1428659');
  });

  it('refuses a town that resolved to a row without its identifier', () => {
    expect(towns).toMatch(/c\.wikidata_qid = r\.qid\) then\s+raise exception 'town % resolved/);
  });

  it('moves a venue only while it still sits on its shell', () => {
    expect(towns).toContain(
      'where v.id = any(r.venue_ids) and v.city_id = r.shell_id and v.duplicate_of_id is null;',
    );
  });

  it('asserts no relinked venue is left on a shell and no town is a placeholder', () => {
    expect(verify).toMatch(/slug like 'tmp-%'\)\) then\s+raise exception 'P1/);
    expect(verify).toMatch(/c\.latitude is null\)\) then\s+raise exception 'P2/);
  });
});
