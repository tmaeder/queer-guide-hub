import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798562482_venue_state_not_country.sql',
  'utf8',
);
let db: PGlite;
const state = async (id: number) =>
  (await db.query<{ state: string | null }>('select state from venues where id=$1', [id])).rows[0]
    .state;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create table countries(id int primary key, code text, name text);
    create table cities(id int primary key, country_id int, region_name text);
    create table venues(id int primary key, city_id int, country_id int, state text);
    insert into countries values (1,'DE','Germany'),(2,'US','United States'),(3,'HK','Hong Kong'),
      (4,'MQ','Martinique'),(5,'ES','Spain');
    insert into cities values (1,1,'Berlin'),(2,2,'Georgia'),(3,3,'Hong Kong'),(4,4,'Fort-de-France'),
      (5,5,'Community of Madrid'),(6,1,null);
    insert into venues values (1,1,1,'Germany'),(2,2,2,'Georgia'),(3,3,3,'Hong Kong'),
      (4,4,4,'Martinique'),(5,5,5,' spain '),(6,6,1,'Germany'),(7,1,2,'Germany'),(8,1,1,null),
      (9,1,1,'Brandenburg');`);
  await db.exec(migration);
}, 60_000);
afterAll(() => db.close());

describe('venue state is a region, not the country', () => {
  it.each<[number, string | null, string]>([
    [1, 'Berlin', 'country replaced by the city region'],
    [5, 'Community of Madrid', 'case and spaces ignored'],
    [2, 'Georgia', 'US state that shares a country name'],
    [3, 'Hong Kong', 'territory whose region is the country'],
    [4, 'Martinique', 'overseas region'],
    [6, 'Germany', 'city without a region'],
    [7, 'Germany', 'city in another country'],
    [8, null, 'empty state'],
    [9, 'Brandenburg', 'another region'],
  ])('row %i -> %s (%s)', async (id, expected) => {
    expect(await state(id)).toBe(expected);
  });

  it('corrects new writes the same way', async () => {
    await db.exec(`insert into venues values (20,1,1,'Germany'),(21,2,2,'Georgia');`);
    expect(await state(20)).toBe('Berlin');
    expect(await state(21)).toBe('Georgia');
    await db.exec(`update venues set state='Germany' where id=9`);
    expect(await state(9)).toBe('Berlin');
  });

  it('can be applied twice', async () => {
    await db.exec(migration);
    expect(await state(1)).toBe('Berlin');
  });
});
