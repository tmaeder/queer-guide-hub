/**
 * "49 030 ..." was stored as +49 49030 ..., which kept duplicate venues apart.
 * Runs the real canonicalize_phone, its rules and the migration in PGlite.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf8');
const BASE = read('99991790877996_phone_canonical_e164.sql');
const MIGRATION = read('99991798559023_venue_repeated_calling_code.sql');

const KEEP = '49e8ed01-ab7a-4d6a-b01a-df6aff089b2c';
const DROP = 'f3ab67a1-d8cb-45da-9c48-47f1e608b769';
const MOVED_KEEP = '1eda4bee-653b-4d0e-939d-a62fe11aff31';
const MOVED_DROP = 'f66ea15c-b3ca-4f1d-a4e5-5b0e2391623a';
const AIDSHILFE = '51abd81a-f66b-44d0-91ce-6a7d6d695998';
const AIDSHILFE_ORG = 'de8c1e18-5ca9-4191-862f-36dba3f7ed27';
const CLUB = 'd35fd3b2-eeed-44f0-b464-011f5ee8e6f3';
const CLUB_DROP = 'f9b01762-d8c2-49e7-8b81-59a584ab5327';
const LOCAL = '00000000-0000-4000-8000-000000000001';

let db: PGlite;
const phone = async (raw: string, country = 'DE') =>
  (
    await db.query<{ e: string | null }>(`select public.canonicalize_phone($1, $2)->>'e164' e`, [
      raw,
      country,
    ])
  ).rows[0].e;
const venue = async (id: string) =>
  (
    await db.query<{ phone: string; address: string; duplicate_of_id: string | null }>(
      'select phone, address, duplicate_of_id from public.venues where id = $1',
      [id],
    )
  ).rows[0];
const migrate = () => db.exec(`begin; ${MIGRATION} commit;`);

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(
    BASE.slice(0, BASE.indexOf('create or replace function public.phone_canonical_guard')),
  );
  await db.exec(`
    create table public.venues (id uuid primary key, phone text, address text,
      name text, category text, description text, enrichment_status jsonb,
      review_status text default 'approved', duplicate_of_id uuid);
    create table public.organizations (id uuid primary key default gen_random_uuid(), phone text);
    create table public.hotels (id uuid primary key default gen_random_uuid(), phone text);
    create function public._venue_merge_core(k uuid, d uuid, a uuid) returns void language sql as
      'update public.venues set duplicate_of_id = k where id = d';
    insert into public.venues (id, phone, address) values
      ('${KEEP}', '+493023638818', 'Cafes'),
      ('${DROP}', '+494903023638818', 'Motzstraße 30, 10777 Berlin, Germany'),
      ('${MOVED_KEEP}', '+493011111111', 'Rüdersdorfer Str. 70'),
      ('${MOVED_DROP}', '+494903029360210', 'Am Wriezener Bahnhof'),
      ('${AIDSHILFE}', null, 'Lange Reihe 30-32'),
      ('${LOCAL}', '+494902912345', 'Jemgum');
    insert into public.venues (id, phone, address, name, category) values
      ('${CLUB}', '+49304497590', 'Greifenhagener Straße 28', 'Sonntags-Club Café', 'cafe'),
      ('${CLUB_DROP}', '+49490304497590', 'Greifenhagener Str. 28', 'Sonntags-Club e.V.', 'community_center');
    insert into public.organizations (id, phone) values ('${AIDSHILFE_ORG}', '+492351990');
    insert into public.organizations (phone) values ('+494903023620354');
  `);
  // The defect exists before the migration, so the assertions below prove the fix.
  expect(await phone('49 030 23638818')).toBe('+494903023638818');
  await migrate();
}, 60_000);

describe('repeated German calling code', () => {
  it.each([
    ['49 030 23638818', '+493023638818'],
    ['+494903023638818', '+493023638818'],
    ['+49490302421630', '+49302421630'],
    ['49 040 240333', '+4940240333'],
    ['49 0172 8121643', '+491728121643'],
    ['+49 (0)30 23638818', '+493023638818'],
  ])('%s becomes %s', async (raw, want) => {
    expect(await phone(raw)).toBe(want);
  });

  it.each(['04902 912345', '4902 912345', '+494902912345'])(
    'keeps the real area code in %s',
    async (raw) => {
      expect(await phone(raw)).toBe('+494902912345');
    },
  );

  it('leaves other countries alone', async () => {
    expect(await phone('044 291 63 62', 'CH')).toBe('+41442916362');
  });
});

describe('data repair', () => {
  it('corrects venues and organisations, not real 0490x numbers', async () => {
    expect((await venue(DROP)).phone).toBe('+493023638818');
    expect((await venue(LOCAL)).phone).toBe('+494902912345');
    const org = await db.query<{ phone: string }>(
      `select phone from public.organizations where id <> '${AIDSHILFE_ORG}'`,
    );
    expect(org.rows[0].phone).toBe('+493023620354');
  });

  it('merges the pair and gives the survivor the street address', async () => {
    expect((await venue(DROP)).duplicate_of_id).toBe(KEEP);
    expect(await venue(KEEP)).toMatchObject({
      address: 'Motzstraße 30, 10777 Berlin, Germany',
      duplicate_of_id: null,
    });
  });

  it('skips a pair whose numbers no longer agree', async () => {
    expect((await venue(MOVED_DROP)).duplicate_of_id).toBeNull();
  });

  it('gives Aidshilfe Hamburg its number with the Hamburg area code', async () => {
    expect((await venue(AIDSHILFE)).phone).toBe('+49402351990');
    const org = await db.query<{ phone: string }>(
      `select phone from public.organizations where id = '${AIDSHILFE_ORG}'`,
    );
    expect(org.rows[0].phone).toBe('+49402351990');
  });

  it('keeps one Sonntags-Club, named and filed as the community centre', async () => {
    expect((await venue(CLUB_DROP)).duplicate_of_id).toBe(CLUB);
    const row = await db.query(`select name, category from public.venues where id = '${CLUB}'`);
    expect(row.rows[0]).toEqual({ name: 'Sonntags-Club', category: 'community_center' });
  });

  it('can run twice', async () => {
    await expect(migrate()).resolves.toBeDefined();
  });
});
