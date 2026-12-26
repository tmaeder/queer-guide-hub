import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const read = (name: string) => readFileSync(`supabase/migrations/${name}`, 'utf8');
const migration = read('99991798306950_marriage_nationwide_year.sql');
const composer = read('20470922084500_safety_note_death_penalty_three_states.sql');
const start = composer.indexOf('CREATE OR REPLACE FUNCTION public.compose_safety_note');
const compose = composer.slice(start, composer.indexOf('END; $$;', start) + 'END; $$;'.length);
const note = (country: string, year: string) =>
  `Same-sex relationships are legal in the ${country}, and same-sex marriage has been recognized ${year}. Town has 3 LGBTQ+ venues.`;

let db: PGlite;
const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
   create function public.death_penalty_risk(j jsonb) returns text language sql immutable as $$ select 'none' $$;
   create function public.safety_fact_norm(t text) returns text language sql immutable as $$ select lower(btrim(coalesce(t,''))) $$;
   ${compose}
   create table public.countries(id int,code text,lgbti_same_sex_unions text);
   create table public.cities(id int,country_id int,safety_notes text,field_provenance jsonb);
   create table public.entity_review_queue(entity_type text,entity_id int,field text,status text,proposed_value jsonb);
   insert into countries values(1,'US','{"summary":"Marriage","marriage":"Yes","marriage_since":2004}'),
    (2,'DE','{"summary":"Marriage","marriage":"Yes","marriage_since":2017}'),(3,'GB','No data');`);
  const add = (id: number, country: number, text: string, provenance: unknown) =>
    db.query('insert into cities values($1,$2,$3,$4)', [id, country, text, provenance]);
  const derived = (text: string, year: string) => ({
    name: { source: 'x' },
    safety_notes: {
      source: 'derived',
      value: text,
      facts: { marriage_since: year, penalty: 'none' },
    },
  });
  const us = note('United States', 'since 2004');
  await add(1, 1, us, derived(us, '2004'));
  await add(2, 1, 'Written by a person.', null);
  const de = note('Germany', 'since 2017');
  await add(3, 2, de, derived(de, '2017'));
  await db.query(`insert into entity_review_queue values('city',2,'safety_notes','open',$1)`, [
    { value: us, risk_tier: 'low' },
  ]);
  await db.exec(`begin;${migration}commit;`);
}, 60_000);
afterAll(() => db.close());

it('gives the year for the whole country and keeps the first region', async () => {
  const [us, de, gb] = await rows<{ u: string }>(
    'select lgbti_same_sex_unions u from countries order by id',
  );
  expect(JSON.parse(us.u)).toEqual({
    summary: 'Marriage',
    marriage: 'Yes',
    marriage_since: 2015,
    marriage_first_region_since: 2004,
  });
  expect(JSON.parse(de.u).marriage_since).toBe(2017);
  expect(gb.u).toBe('No data');
});

it('corrects only the phrase, so the nightly job sees no changed law', async () => {
  const [us, person, de] = await rows<{
    safety_notes: string;
    field_provenance: { name: unknown; safety_notes: Record<string, unknown> };
  }>('select * from cities order by id');
  const fixed = note('United States', 'nationwide since 2015');
  expect(us.safety_notes).toBe(fixed);
  expect(us.field_provenance.name).toEqual({ source: 'x' });
  expect(us.field_provenance.safety_notes).toMatchObject({
    source: 'derived',
    value: fixed,
    facts: { marriage_since: '2015', penalty: 'none' },
    corrected: { from: note('United States', 'since 2004') },
  });
  expect(person.safety_notes).toBe('Written by a person.');
  expect(de.safety_notes).toBe(note('Germany', 'since 2017'));
  expect(
    (await rows<{ v: string }>(`select proposed_value->>'value' v from entity_review_queue`))[0].v,
  ).toBe(fixed);
});

it('new notes say nationwide, and a second run changes nothing', async () => {
  const before = await rows('select * from cities order by id');
  await db.exec(`begin;${migration}commit;`);
  expect(await rows('select * from cities order by id')).toEqual(before);
  const [{ n }] = await rows<{ n: string }>(
    `select compose_safety_note('{"country_name":"United States","equality_score":80,"criminalizing":false,"marriage":"Yes","marriage_since":2015,"unions_summary":"Marriage"}')->>'note' n`,
  );
  expect(n).toContain('same-sex marriage has been recognized nationwide since 2015');
});
