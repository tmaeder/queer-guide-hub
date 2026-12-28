/** Runs the real migration in PGlite: profiles.location keeps city and country only. */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../../../supabase/migrations');
const FILE = readdirSync(DIR).find((f) => f.endsWith('_profile_location_city_country_only.sql'))!;
const LEGACY = '59, Zollstrasse, Gewerbeschule, Zurich, District Zurich, Zurich, 8031, Switzerland';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon; create role authenticated;
    create schema api_private;
    create table public.countries (id uuid primary key default gen_random_uuid(),
      code text, name text, name_i18n jsonb);
    create table public.cities (id uuid primary key default gen_random_uuid(),
      country_id uuid, name text, name_local text, name_i18n jsonb);
    create table public.profiles (id uuid primary key default gen_random_uuid(), location text);
    insert into public.countries (code, name, name_i18n) values
      ('CH','Switzerland','{"de":"Schweiz","fr":"Suisse"}'), ('DE','Germany','{"de":"Deutschland"}'),
      ('US','United States','{"de":"Vereinigte Staaten"}');
    insert into public.cities (country_id, name, name_local, name_i18n)
      select c.id, v.n, v.l, v.i::jsonb from (values
        ('CH','Zurich','Zürich','{"de":"Zürich"}'), ('DE','Berlin','Berlin',null),
        ('DE','Munich','München','{"de":"München"}'), ('US','Springfield',null,null)
      ) v(k,n,l,i) join public.countries c on c.code = v.k;
    insert into public.profiles (location) values ('${LEGACY}'), ('Berlin, Germany'), (null);
  `);
  const sql = readFileSync(resolve(DIR, FILE), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});
afterAll(() => db?.close());

const stored = async (location: string | null) =>
  (
    await db.query<{ location: string | null }>(
      'insert into public.profiles (location) values ($1) returning location',
      [location],
    )
  ).rows[0].location;

describe('profiles.location', () => {
  it.each([
    [LEGACY, 'Zurich, Switzerland'],
    ['Zollstrasse 59, 8031 Zürich, Schweiz', 'Zürich, Schweiz'],
    ['8031 Zürich, Schweiz', 'Zürich, Schweiz'],
    ['Zürich, Schweiz', 'Zürich, Schweiz'],
    ['München, Bayern, Deutschland', 'München, Deutschland'],
    ['Elmshorn, Schleswig-Holstein, Deutschland', 'Elmshorn, Deutschland'],
    ['Musterweg, Kleindorf, Deutschland', 'Deutschland'],
    ['Musterweg 5, Kleindorf, Deutschland', 'Deutschland'],
    ['12 Elm Street, Springfield, IL, USA', 'Springfield, USA'],
    ['12 Elm Street, Springfield', 'Springfield'],
    ['Zollstrasse 59', null],
    ['10115 Berlin', 'Berlin'],
    ['Berlin 10115', 'Berlin'],
    ['Berlin', 'Berlin'],
    ['Portland, Oregon', 'Portland, Oregon'],
    ['Deutschland', 'Deutschland'],
    ['  ', null],
    [null, null],
  ])('stores %j as %j', async (input, expected) => {
    const first = await stored(input);
    expect(first).toBe(expected);
    expect(await stored(first)).toBe(expected);
  });

  it('shortened the existing rows and kept only their originals', async () => {
    const { rows } = await db.query<{ location: string; now: string }>(
      `select o.location, p.location as now from api_private.profile_location_originals o
         join public.profiles p on p.id = o.profile_id`,
    );
    expect(rows).toEqual([{ location: LEGACY, now: 'Zurich, Switzerland' }]);
  });

  it('shortens updates too', async () => {
    const { rows } = await db.query<{ location: string }>(
      `update public.profiles set location = '${LEGACY}' where location = 'Berlin, Germany'
       returning location`,
    );
    expect(rows).toEqual([{ location: 'Zurich, Switzerland' }]);
  });

  it('hides the originals from the API roles', async () => {
    await db.exec('grant usage on schema api_private to authenticated; set role authenticated');
    await expect(db.query('select * from api_private.profile_location_originals')).rejects.toThrow(
      /permission denied/,
    );
    await db.exec('reset role');
  });
});
