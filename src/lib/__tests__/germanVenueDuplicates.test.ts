/**
 * Runs the phone list and the venue merges in PGlite with the real
 * _venue_merge_core (as created in 20350101100000).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf8');
const MIGRATION = read('99991798573294_german_venue_phones_and_duplicates.sql');
const CORE = read('20350101100000_venue_merge_records_moved_rows.sql').match(
  /CREATE OR REPLACE FUNCTION public\._venue_merge_core[\s\S]*?\$function\$;/,
)![0];

const KALWIL = ['49e8ed01-ab7a-4d6a-b01a-df6aff089b2c', 'f3ab67a1-d8cb-45da-9c48-47f1e608b769'];
const FLAX = ['9e60ed81-e9fa-451c-bf5b-e0fb0b515638', '900c1da2-df51-4fa8-b21f-652edaf80028'];
const ROB = ['05339eb1-44e8-4031-a87d-9b6c3c94e398', 'dbe42685-17de-43b4-ac91-ed990e517f78'];
const AIDSHILFE = ['51abd81a-f66b-44d0-91ce-6a7d6d695998', '7b5f69fc-99db-44f0-a17d-a8f7dd242b3c'];
const CLUB = ['d35fd3b2-eeed-44f0-b464-011f5ee8e6f3', 'f9b01762-d8c2-49e7-8b81-59a584ab5327'];
const OLDTIMER = ['e044f531-54ad-46f3-bd80-3f14d0e75409', '5d7acc92-0963-41f3-8d2a-0d898651afcf'];
const OLDTIMER_ORG = [
  '60162850-318b-48da-87d5-c5283f459783',
  'a4ff7eaf-487d-4163-8ff4-a65a65d899c2',
];
const AIDSHILFE_ORG = 'de8c1e18-5ca9-4191-862f-36dba3f7ed27';
const UNLISTED = '00000000-0000-4000-8000-000000000001';
const EVENT = '00000000-0000-4000-8000-0000000000e1';

let db: PGlite;
const row = async (table: string, id: string) =>
  (
    await db.query<Record<string, string | null>>(`select * from public.${table} where id = $1`, [
      id,
    ])
  ).rows[0];
const audits = async () =>
  (await db.query<{ n: number }>('select count(*)::int n from public.venue_merge_audit')).rows[0].n;
const migrate = () => db.exec(`begin; ${MIGRATION} commit;`);

beforeAll(async () => {
  db = await PGlite.create();
  const byVenue = ['events', 'festivals', 'marketplace_listings', 'trip_places', 'venue_checkins'];
  await db.exec(`
    create table public.venues (id uuid primary key, phone text, address text, name text,
      slug text, category text, description text, enrichment_status jsonb, closed_at timestamptz,
      review_status text default 'approved', duplicate_of_id uuid, updated_at timestamptz);
    create table public.organizations (id uuid primary key, name text, phone text,
      status text default 'active', duplicate_of_id uuid);
    ${byVenue.map((t) => `create table public.${t} (id uuid primary key, venue_id uuid);`).join('\n')}
    create table public.venue_reviews (id uuid, venue_id uuid, user_id uuid);
    create table public.venue_personal_visits (venue_id uuid, user_id uuid);
    create table public.guide_picks (id uuid, guide_id uuid, entity_type text, entity_id uuid);
    create table public.venue_sources (id uuid, venue_id uuid, source_slug text, source_entity_id text);
    create table public.venue_slug_redirects (old_slug text primary key, venue_id uuid);
    create table public.venue_merge_audit (id uuid default gen_random_uuid(), keep_id uuid,
      drop_id uuid, actor uuid, reparented jsonb, details jsonb);
    ${CORE}
    create function public._organization_merge_core(k uuid, d uuid, a uuid) returns jsonb language sql as
      'update public.organizations set duplicate_of_id = k where id = d; select ''{}''::jsonb';
    insert into public.venues (id, name, slug, phone, address, category) values
      ('${KALWIL[0]}', 'Cafe Kalwil', 'cafe-kalwil', '+493023638818', 'Cafes', 'cafe'),
      ('${KALWIL[1]}', 'Café Kalwil Berlin', 'cafe-kalwil-berlin', '+494903023638818', 'Motzstraße 30, 10777 Berlin, Germany', 'cafe'),
      ('${FLAX[0]}', 'Flax', 'flax', '+493011111111', 'Chodowieckistraße 41', 'bar'),
      ('${FLAX[1]}', 'FLAX Bar Weekendclub', 'flax-bar', '+494903025782573', 'Chodowieckistraße 41', 'bar'),
      ('${ROB[0]}', 'Renamed', 'rob-berlin', '+493062704270', 'Motzstr. 25', 'shop'),
      ('${ROB[1]}', 'RoB', 'rob', '+494903062704270', 'Motzstraße 25', 'shop'),
      ('${AIDSHILFE[0]}', 'Aidshilfe Hamburg', 'aidshilfe', null, 'Lange Reihe 30-32, 20099 Hamburg', 'community_center'),
      ('${AIDSHILFE[1]}', 'AIDS-Hilfe Hamburg e.V.', 'aids-hilfe', null, 'Lange Reihe 30-32', 'community_center'),
      ('${CLUB[0]}', 'Sonntags-Club Café', 'sonntags-club-cafe', '+49304497590', 'Greifenhagener Straße 28', 'cafe'),
      ('${CLUB[1]}', 'Sonntags-Club e.V.', 'sonntags-club', '+49490304497590', 'Greifenhagener Str. 28', 'community_center'),
      ('${OLDTIMER[0]}', 'Der neue Oldtimer', 'oldtimer', '+493023620354', 'Lietzenburger Straße 12', 'bar'),
      ('${OLDTIMER[1]}', 'The New Old Timers', 'new-old-timers', '+494903023620354', '12 Lietzenburger Straße', 'bar'),
      ('${UNLISTED}', 'Jemgum', 'jemgum', '+494902912345', 'Jemgum', 'bar');
    insert into public.events (id, venue_id) values ('${EVENT}', '${KALWIL[1]}');
    insert into public.organizations (id, name, phone) values
      ('${OLDTIMER_ORG[0]}', 'Der neue Oldtimer', '+493023620354'),
      ('${OLDTIMER_ORG[1]}', 'The New Oldtimer', '+494903023620354'),
      ('${AIDSHILFE_ORG}', 'Aidshilfe Hamburg', '+492351990');
  `);
  await migrate();
}, 60_000);

describe('German venue phones and duplicates', () => {
  it('merges the two Kalwil rows and keeps address, event and old link', async () => {
    expect((await row('venues', KALWIL[1])).duplicate_of_id).toBe(KALWIL[0]);
    expect(await row('venues', KALWIL[0])).toMatchObject({
      phone: '+493023638818',
      address: 'Motzstraße 30, 10777 Berlin, Germany',
      duplicate_of_id: null,
    });
    expect((await row('events', EVENT)).venue_id).toBe(KALWIL[0]);
    const link = await db.query(
      `select venue_id from public.venue_slug_redirects where old_slug = 'cafe-kalwil-berlin'`,
    );
    expect(link.rows).toEqual([{ venue_id: KALWIL[0] }]);
  });

  it('corrects the number but does not merge when a row changed', async () => {
    expect(await row('venues', FLAX[1])).toMatchObject({
      phone: '+493025782573',
      duplicate_of_id: null,
    });
    expect(await row('venues', ROB[1])).toMatchObject({
      phone: '+493062704270',
      duplicate_of_id: null,
    });
  });

  it('leaves unlisted numbers alone', async () => {
    expect((await row('venues', UNLISTED)).phone).toBe('+494902912345');
  });

  it('merges Aidshilfe Hamburg by address and gives it its number', async () => {
    expect((await row('venues', AIDSHILFE[1])).duplicate_of_id).toBe(AIDSHILFE[0]);
    expect((await row('venues', AIDSHILFE[0])).phone).toBe('+49402351990');
    expect((await row('organizations', AIDSHILFE_ORG)).phone).toBe('+49402351990');
  });

  it('keeps one Sonntags-Club, named and filed as the community centre', async () => {
    expect((await row('venues', CLUB[1])).duplicate_of_id).toBe(CLUB[0]);
    expect(await row('venues', CLUB[0])).toMatchObject({
      name: 'Sonntags-Club',
      category: 'community_center',
    });
  });

  it('merges the two Oldtimer organisations with the bar', async () => {
    expect((await row('venues', OLDTIMER[1])).duplicate_of_id).toBe(OLDTIMER[0]);
    expect(await row('organizations', OLDTIMER_ORG[1])).toMatchObject({
      phone: '+493023620354',
      duplicate_of_id: OLDTIMER_ORG[0],
    });
  });

  it('can run twice without another merge', async () => {
    const n = await audits();
    expect(n).toBe(4);
    await migrate();
    expect(await audits()).toBe(n);
  });
});
