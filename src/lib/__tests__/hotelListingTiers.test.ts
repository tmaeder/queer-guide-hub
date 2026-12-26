/** Runs the real migration: duplicate hotels merge without losing details, and tiers follow what the listing says. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_hotel_listing_tiers.sql'))!,
  ),
  'utf8',
);
const PAIRS = [...SQL.matchAll(/\(\d+,'([0-9a-f-]{36})'::uuid,'([0-9a-f-]{36})'::uuid\)/g)].map(
  (m) => [m[1], m[2]],
);
const EVIDENCE = [
  ...SQL.slice(SQL.indexOf('unnest(array[\n')).matchAll(/'([0-9a-f]{8}-[0-9a-f-]{27})'/g),
].map((m) => m[1]);
let db: PGlite;
const one = async (sql: string, args: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(sql, args)).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.organizations(id uuid primary key,primary_venue_id uuid,duplicate_of_id uuid);
    create table public.venues(id uuid primary key,duplicate_of_id uuid,category text default 'hotel',website text,phone text,
      email text,address text,description text,images text[],star_rating numeric,price_range int,organization_id uuid,
      amenities text[],tags text[],enrichment_status jsonb);
    create function public._venue_merge_core(k uuid,d uuid,a uuid) returns void language sql as
      $$update public.venues set duplicate_of_id=k where id=d$$;`);
  const drops = new Set(PAIRS.map((p) => p[1]));
  for (const id of new Set([...EVIDENCE, ...PAIRS.flat()])) {
    // Every row that goes away carries details its twin lacks.
    await db.query(
      `insert into public.venues(id,phone,description,images,tags) values($1,$2,$3,$4,$5)`,
      drops.has(id)
        ? [
            id,
            '+34900',
            'Men-only bungalows with a pool.',
            ['https://x/1.jpg'],
            ['men-only', 'cabaret'],
          ]
        : [id, null, 'Foo is a venue in Bar, ES', null, ['queer-friendly']],
    );
  }
  await db.exec(SQL);
}, 60_000);
afterAll(() => db.close());

it('merges every pair and keeps what only the duplicate knew', async () => {
  expect(PAIRS.length).toBeGreaterThan(60);
  for (const [keep, drop] of PAIRS) {
    expect((await one('select duplicate_of_id d from venues where id=$1', [drop])).d).toBe(keep);
  }
  const [keep] = PAIRS[PAIRS.length - 1];
  expect(await one('select phone,description,images,tags from venues where id=$1', [keep])).toEqual(
    {
      phone: '+34900',
      description: 'Men-only bungalows with a pool.',
      images: ['https://x/1.jpg'],
      tags: ['queer-friendly', 'men-only'],
    },
  );
});

it('never merges into a row that is itself a duplicate, and lists no hotel twice', () => {
  const keeps = new Set(PAIRS.map((p) => p[0]));
  const drops = PAIRS.map((p) => p[1]);
  expect(drops.filter((d) => keeps.has(d))).toEqual([]);
  expect(new Set(drops).size).toBe(drops.length);
  expect(new Set(EVIDENCE).size).toBe(EVIDENCE.length);
});

it('gives every kept hotel a verdict and can run again', async () => {
  const n = async () =>
    await one(`select count(*)::int n,count(*) filter (where v.duplicate_of_id is not null)::int merged
      from hotel_queer_evidence e join venues v on v.id=e.venue_id`);
  const before = await n();
  expect(before).toEqual({ n: EVIDENCE.length, merged: 0 });
  for (const [keep] of PAIRS)
    expect(
      (await one('select kind from hotel_queer_evidence where venue_id=$1', [keep]))?.kind,
    ).toMatch(/^(queer|welcoming)$/);
  await db.exec(SQL);
  expect(await n()).toEqual(before);
});

it.each([
  ['queer', null, null, 1],
  ['welcoming', null, null, 1],
  [
    'not_lodging',
    'A pub on Oxford Street with three bars and live music.',
    ['https://x/1.jpg'],
    null,
  ],
  ['none', 'Historic downtown hotel dating to 1923 with a rooftop pool.', null, 2],
  [null, 'JW Marriott Charlotte is a hotel in Charlotte, North Carolina, United States.', null, 3],
  [null, 'Hostal Chueca is listed under Hostels in Madrid, Spain.', null, 3],
  [null, null, ['https://agwpullzone.b-cdn.net/venueplaceholderimgs/hotels_v2.jpg'], 3],
  [null, null, ['https://img.queer.guide/venue-images/a.jpg'], 2],
  [null, null, null, 3],
])('tier of %s / %s / %s is %s', async (kind, description, images, want) => {
  const r = await one('select public.hotel_listing_tier($1,$2,$3) t', [kind, description, images]);
  expect(r.t).toBe(want);
});

it('is closed to visitors', async () => {
  const r = await one(`select has_table_privilege('anon','public.hotel_queer_evidence','select') a,
    has_table_privilege('authenticated','public.hotel_queer_evidence','select') b,
    has_function_privilege('anon','public.hotel_listing_tier(text,text,text[])','execute') c`);
  expect(r).toEqual({ a: false, b: false, c: false });
});
