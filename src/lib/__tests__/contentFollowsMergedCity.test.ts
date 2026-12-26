/** Content written with a merged city must land on the surviving one, and unmerging must still work. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = ['_content_follows_merged_city.sql', '_repair_content_on_merged_cities.sql'].map(
  (name) =>
    readFileSync(
      join(
        DIR,
        readdirSync(DIR).find((f) => f.endsWith(name))!,
      ),
      'utf8',
    ),
);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [KEEP, GONE, GONE2, OTHER] = [id(1), id(2), id(3), id(4)];

it('repairs, redirects new writes and lets unmerge move content back', async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema api_private;
    create table public.cities(id uuid primary key,duplicate_of_id uuid);
    create table public.venues(id int primary key,city_id uuid); create table public.events(id int primary key,city_id uuid);
    create table public.organizations(id int primary key,city_id uuid); create table public.hotels(id int primary key,city_id uuid);
    create table public.news_articles(id int primary key,city_ids uuid[]);
    create table public.news_article_cities(id int primary key,article_id int,city_id uuid,unique(article_id,city_id));
    insert into public.cities values('${KEEP}',null),('${GONE}','${KEEP}'),('${GONE2}','${KEEP}'),('${OTHER}',null);
    insert into public.venues values(1,'${GONE}'),(2,'${OTHER}'); insert into public.organizations values(1,'${GONE}');
    insert into public.news_articles values(1,'{${GONE},${KEEP},${OTHER}}'),(2,'{${GONE},${GONE2}}'),(3,'{${OTHER}}');
    insert into public.news_article_cities values(1,1,'${GONE}'),(2,1,'${KEEP}'),(3,1,'${OTHER}'),(4,2,'${GONE}'),(5,2,'${GONE2}');
  `);
  for (const sql of SQL) await db.exec(`begin;${sql};commit;`);
  const all = async (sql: string) => (await db.query(sql, [], { rowMode: 'array' })).rows;
  expect(await all('select id,city_id from venues order by id')).toEqual([
    [1, KEEP],
    [2, OTHER],
  ]);
  expect(await all('select article_id,city_id from news_article_cities order by 1,2')).toEqual([
    [1, KEEP],
    [1, OTHER],
    [2, KEEP],
  ]);
  expect(await all('select id,cardinality(city_ids) from news_articles order by 1')).toEqual([
    [1, 2],
    [2, 1],
    [3, 1],
  ]);

  for (const t of ['venues', 'events', 'organizations', 'hotels']) {
    await db.exec(`insert into public.${t} values(9,'${GONE}')`);
    expect(await all(`select city_id from ${t} where id=9`)).toEqual([[KEEP]]);
  }
  await db.exec(`update public.venues set city_id='${GONE}' where id=2`);
  expect(await all('select city_id from venues where id=2')).toEqual([[KEEP]]);
  // unmerge_cities moves rows from the survivor to the merged city before it clears the flag.
  await db.exec(`update public.venues set city_id='${GONE}' where id=1`);
  expect(await all('select city_id from venues where id=1')).toEqual([[GONE]]);
  await db.close();
}, 60_000);
