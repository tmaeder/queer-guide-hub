/** The CMS city search must find a catalogue city whether or not it has a GeoNames id. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_search_canonical_cities.sql'))!,
  ),
  'utf8',
);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const US = id(1);
const CH = id(2);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema api_private;
    create function public.normalize_name(n text) returns text language sql immutable as $$
      select btrim(regexp_replace(translate(lower(coalesce(n,'')),'èéü','eeu'),'[^a-z0-9]+',' ','g'))$$;
    create function api_private.geonames_alias_keys(p text[]) returns text[] language sql immutable as $$
      select array(select distinct lower(btrim(n)) from unnest(p) n where btrim(n)<>'')$$;
    create table public.countries(id uuid primary key,code text,name text);
    create table public.geo_subdivisions(code text primary key,name text);
    create table public.geonames_places(id int primary key,name text,ascii_name text,name_en text,alternate_names text[]);
    create table public.cities(id uuid primary key,name text,name_en text,name_normalized text,country_id uuid,region_code text,
      region_name text,population int,shell_status text default 'real',duplicate_of_id uuid,geonames_id int,enrichment_status jsonb default '{}');
    create table public.city_aliases(city_id uuid,alias text,alias_key text);
    insert into public.countries values('${US}','US','United States'),('${CH}','CH','Switzerland');
    insert into public.geo_subdivisions values('US-AL','Alabama'),('US-NY','New York'),('US-IL','Illinois'),('CH-GE','Geneva');
    insert into public.geonames_places values(2660646,'Genève','Geneve','Geneva','{Genf,ジュネーヴ}');
    insert into public.cities(id,name,country_id,region_code,region_name,population,geonames_id) values
      ('${id(10)}','Geneva','${US}','US-AL','Alabama',4245,null),
      ('${id(11)}','Geneva','${US}','US-NY','New York',12812,null),
      ('${id(12)}','Geneva','${US}','US-IL','IL',21393,null),
      ('${id(13)}','Geneva','${CH}','CH-GE','Geneva',203856,2660646),
      ('${id(14)}','Genevatown','${US}',null,null,9,null),
      ('${id(15)}','Geneva County','${US}','US-AL','Alabama',9,null),
      ('${id(16)}','Geneva Old','${US}','US-AL','Alabama',9,null);
    update public.cities set name_normalized=public.normalize_name(name);
    update public.cities set enrichment_status='{"disposition":{"state":"not_a_city"}}' where id='${id(15)}';
    update public.cities set duplicate_of_id='${id(10)}' where id='${id(16)}';
    insert into public.city_aliases values('${id(13)}','Genève','geneve');
  `);
  await db.exec(SQL);
}, 60_000);
afterAll(() => db.close());

async function search(query: string, country: string | null = null) {
  const { rows } = await db.query<{ name: string; region_code: string | null; exact: boolean }>(
    'select name,region_code,exact from public.search_canonical_cities($1,$2)',
    [query, country],
  );
  return rows.filter((r) => r.exact).map((r) => r.region_code);
}

describe('search_canonical_cities', () => {
  it('finds Geneva in Alabama, New York and Illinois without a GeoNames id', async () => {
    expect(await search('Geneva', US)).toEqual(['US-IL', 'US-NY', 'US-AL']);
    expect(await search('Geneva')).toEqual(['CH-GE', 'US-IL', 'US-NY', 'US-AL']);
  });

  it.each([
    ['Geneva, AL', 'US-AL'],
    ['geneva alabama', 'US-AL'],
    ['Geneva New York', 'US-NY'],
    ['Geneva, Illinois', 'US-IL'],
    ['Geneva US-IL', 'US-IL'],
    ['Geneva, Switzerland', 'CH-GE'],
  ])('reads the region or country in "%s"', async (query, region) => {
    expect(await search(query)).toEqual([region]);
  });

  it.each(['Genève', 'Genf', 'ジュネーヴ'])(
    'finds the Swiss city by its alias %s',
    async (query) => {
      expect(await search(query)).toEqual(['CH-GE']);
    },
  );

  it('lists names that only start with the text, but not as exact', async () => {
    const { rows } = await db.query<{ name: string; exact: boolean }>(
      `select name,exact from public.search_canonical_cities('Genevat')`,
    );
    expect(rows).toEqual([{ name: 'Genevatown', exact: false }]);
  });

  it('leaves out merged records and places that are not cities', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select name from public.search_canonical_cities('Geneva',$1)`,
      [US],
    );
    expect(rows.map((r) => r.name)).not.toContain('Geneva County');
    expect(rows.map((r) => r.name)).not.toContain('Geneva Old');
  });

  it('treats typed wildcards as text and ignores single letters', async () => {
    expect(await search('%%')).toEqual([]);
    expect(await search('G')).toEqual([]);
  });
});
