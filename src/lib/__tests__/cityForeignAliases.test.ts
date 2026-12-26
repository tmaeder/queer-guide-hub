/** Aliases harvested from another place's Wikidata entry are removed; the city's own names stay. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const FILE = readdirSync(DIR).find((f) => f.endsWith('_city_foreign_aliases.sql'))!;

it('removes only the foreign aliases, keeps them in the provenance and moves Rogers to Arkansas', async () => {
  const db = new PGlite();
  await db.exec(`
    create function public.normalize_name(n text) returns text language sql immutable as $$
      select btrim(regexp_replace(lower(coalesce(n,'')),'[^a-z0-9]+',' ','g'))$$;
    create table public.cities(id int primary key,slug text,name text,name_local text,region_name text,region_code text,
      wikipedia_title text,duplicate_of_id int,field_provenance jsonb);
    create table public.city_aliases(id serial primary key,city_id int,alias text);
    insert into public.cities(id,slug,name,name_local,region_name,wikipedia_title,duplicate_of_id,field_provenance) values
      (1,'geneva-1','Geneva','Geneva','Alabama',null,null,null),
      (2,'geneva','Geneva','Genève','Geneva','Geneva',null,'{"name":{"source":"x"}}'),
      (3,'newcastle','Newcastle','Newcastle','New South Wales',null,null,'{"name":{"source":"x"}}'),
      (4,'salt-lake-city-united-states','Salt Lake City',null,'Utah',null,null,null),
      (5,'rogers','Rogers',null,'Texas','Rogers, Arkansas',null,null),
      (6,'rogers-2','Rogers',null,'Texas','Rogers, Texas',null,null);
    insert into public.city_aliases(city_id,alias) values
      (1,'Genf'),(1,'Genève'),(1,'GENEVA'),(2,'Genf'),(2,'Genève'),
      (3,'Newcastle upon Tyne'),(3,'Newcastle NSW'),(4,'SLC'),(4,'Deseret');
  `);
  await db.exec(`begin;${readFileSync(join(DIR, FILE), 'utf8')};commit;`);
  const aliases = await db.query<{ city_id: number; a: string }>(
    `select city_id,string_agg(alias,'|' order by id) a from public.city_aliases group by 1 order by 1`,
  );
  expect(aliases.rows.map((r) => [r.city_id, r.a])).toEqual([
    [1, 'GENEVA'],
    [2, 'Genf|Genève'],
    [3, 'Newcastle NSW'],
    [4, 'SLC'],
  ]);
  const cities = await db.query<{
    id: number;
    region_name: string;
    field_provenance: Record<string, { aliases?: string[] }>;
  }>('select id,region_name,field_provenance from public.cities order by id');
  expect(cities.rows[0].field_provenance.aliases_removed.aliases?.sort()).toEqual([
    'Genf',
    'Genève',
  ]);
  expect(cities.rows[1].field_provenance).toEqual({ name: { source: 'x' } });
  expect(cities.rows[2].field_provenance.name).toEqual({ source: 'x' });
  expect(cities.rows.slice(4).map((r) => r.region_name)).toEqual(['Arkansas', 'Texas']);
  await db.close();
}, 60_000);
