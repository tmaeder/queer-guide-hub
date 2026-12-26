import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798306901_human_field_edit_consistency.sql',
  'utf8',
);
const translations = { de: 'Genf ist …', fr: 'Genève est …' };
const provenance = {
  description: {
    source: 'wikipedia',
    source_url: 'https://en.wikipedia.org/wiki/Geneva',
    candidates: [{ source: 'wikipedia', value: 'Geneva is in Switzerland.' }],
  },
  population: { source: 'wikidata' },
  coords: { source: 'wikipedia' },
};
let db: PGlite;
const row = async () =>
  (await db.query<Record<string, never>>('select * from public.cities')).rows[0] as Record<
    string,
    Record<string, Record<string, unknown>>
  >;
const as = async (role: string, sql: string) => {
  await db.exec(`set role ${role}`);
  try {
    await db.exec(sql);
  } finally {
    await db.exec('reset role');
  }
};
const edit = (set: string, role = 'authenticated') => as(role, `update public.cities set ${set}`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema api_private;create schema auth;
   grant usage on schema auth to public;
   create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000f1'::uuid $$;
   create table public.cities(id int primary key,name text,description text,name_i18n jsonb,description_i18n jsonb,population int,
    latitude numeric,longitude numeric,field_provenance jsonb,key text generated always as (lower(name)) stored);
   create table public.countries(id int,description text,description_i18n jsonb);
   grant all on public.cities,public.countries to authenticated,service_role;
   create function public.job_like() returns void language sql security definer as $$ update public.cities set description='from a function' $$;`);
  await db.exec(migration);
}, 60_000);
afterAll(() => db.close());
beforeEach(() =>
  db.query(`with gone as (delete from public.cities) select 1`).then(() =>
    db.query(
      `insert into public.cities(id,name,description,name_i18n,description_i18n,population,latitude,longitude,field_provenance)
       values(1,'Geneva','Geneva is in Switzerland.','{"de":"Genf"}',$1,5,46.2,6.1,$2)`,
      [translations, provenance],
    ),
  ),
);

describe('a correction by a person', () => {
  it('drops the translations of that field and records who set it, in one statement', async () => {
    await edit(`description='Geneva is a city in Alabama.'`);
    const city = await row();
    expect(city.description_i18n).toEqual({});
    expect(city.name_i18n).toEqual({ de: 'Genf' });
    expect(city.field_provenance.description).toEqual({
      source: 'manual',
      sources: ['manual'],
      actor_kind: 'human',
      edited_by: '00000000-0000-0000-0000-0000000000f1',
      edited_at: expect.any(String),
      replaced: { source: 'wikipedia', source_url: 'https://en.wikipedia.org/wiki/Geneva' },
    });
    expect(city.field_provenance.population).toEqual({ source: 'wikidata' });
    expect(city.key).toBe('geneva');
  });

  it('keeps translations and provenance the same edit wrote', async () => {
    await edit(
      `description='New',description_i18n='{"de":"Neu"}',field_provenance='{"description":{"source":"import"}}'`,
    );
    const city = await row();
    expect(city.description_i18n).toEqual({ de: 'Neu' });
    expect(city.field_provenance).toEqual({ description: { source: 'import' } });
  });

  it('records a corrected number and coordinate without touching translations', async () => {
    await edit('population=7,longitude=-85.8');
    const city = await row();
    expect(city.description_i18n).toEqual(translations);
    expect(city.field_provenance.population.source).toBe('manual');
    expect(city.field_provenance.coords.source).toBe('manual');
    expect(city.field_provenance.description.source).toBe('wikipedia');
  });

  it('changes nothing when the same text is saved again', async () => {
    await edit('description=description,population=population');
    const city = await row();
    expect(city.description_i18n).toEqual(translations);
    expect(city.field_provenance).toEqual(provenance);
  });

  it('works on a table without provenance', async () => {
    await db.exec(`insert into public.countries values(1,'a','{"de":"b"}')`);
    await as('authenticated', `update public.countries set description='c'`);
    expect((await db.query('select description_i18n t from public.countries')).rows).toEqual([
      { t: {} },
    ]);
  });
});

it.each([
  ['a job', `update public.cities set description='x'`, 'service_role'],
  ['a function that records its own source', 'select public.job_like()', 'authenticated'],
])('leaves %s alone', async (_, sql, role) => {
  await as(role, sql);
  const city = await row();
  expect(city.description_i18n).toEqual(translations);
  expect(city.field_provenance).toEqual(provenance);
});
