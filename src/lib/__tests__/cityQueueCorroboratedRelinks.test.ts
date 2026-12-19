import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261219151412: six venues move off placeholder city shells onto the
 * city that two signals corroborate; two Chiang Mai subdistricts become
 * localities. Comment lines are stripped so the header cannot satisfy an
 * assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261219151412_city_queue_corroborated_relinks.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const relink = sql.slice(sql.indexOf('do $relink$'), sql.indexOf('$relink$;'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('city queue corroborated relinks', () => {
  it('moves a venue only while it still sits on the shell', () => {
    expect(relink).toContain(
      'where v.id = r.venue_id and v.city_id = r.from_city and v.duplicate_of_id is null',
    );
    expect(
      (relink.match(/::uuid, '[0-9a-f-]{36}'::uuid, '[0-9a-f-]{36}'::uuid\)/g) ?? []).length,
    ).toBe(6);
  });

  it('never archives, merges or renames a city', () => {
    expect(sql).not.toMatch(/archive_city_as_nonplace|merge_cities|update public\.cities/i);
  });

  it('records every move', () => {
    expect(relink).toContain("'city_queue_corroborated_relink:v1'");
    expect(relink).toMatch(
      /if found then\s+v_moved := v_moved \+ 1;\s+insert into public\.admin_review_repairs/,
    );
  });

  it('does not write the generated locality key and stays soft on a rebuild', () => {
    expect(sql).toContain('insert into public.city_localities(country_id, locality_name, kind,');
    expect(verify).toContain(
      "if exists (select 1 from public.cities where id = 'b39a1a89-8a9b-40e3-ac33-bfdf6a178a3f')",
    );
    expect(verify).toMatch(/< 2 then\s+raise exception 'P2/);
    expect(verify).toMatch(/and v\.duplicate_of_id is null\) then\s+raise exception 'P1/);
  });
});
