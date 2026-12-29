import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { isOpenNow } from '@/utils/openingHours';

// The guard that returns a venue to its imported category unless a decision is stamped.
const guardFile = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/20261213201356_venue_primary_category_evidence.sql',
  ),
  'utf8',
);
const guardStart = guardFile.indexOf(
  'CREATE OR REPLACE FUNCTION public.guard_venue_category_detail()',
);
const guard = guardFile.slice(guardStart, guardFile.indexOf('$$;', guardStart) + 3);

// Load the real database country guard, not an always-successful merge stub.
const countryGuardFile = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991791810016_place_duplicate_country_guard.sql'),
  'utf8',
);
const countryGuardStart = countryGuardFile.indexOf(
  'create or replace function public.assert_place_duplicate_country()',
);
const countryGuard = countryGuardFile.slice(
  countryGuardStart,
  countryGuardFile.indexOf('$$;', countryGuardStart) + 3,
);

const MIGRATION = '99991798512624_berlin_the_jaxx_google_comparison';
const sql = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);

const JAXX = '67a1e0cc-9ac4-4205-8974-41ff8ae14cfc';
const MAN = 'c3486c27-ba1f-4b52-addc-e6a13bca53c3';
const BELPER = 'ceb28c32-6689-4a68-98b3-4d11bd58d5ad';

type Row = Record<string, unknown> & { hours: Record<string, unknown> };

let db: PGlite;
const venue = async (id: string) =>
  (await db.query<Row>('select * from public.venues where id = $1', [id])).rows[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table public.venue_sources (venue_id uuid, source_slug text, payload jsonb);
    create function public.venue_source_category(text, jsonb) returns text language sql as $q$ select 'shop' $q$;
    create function public.venue_category_source_matches(text, numeric, numeric, jsonb) returns boolean
      language sql as 'select true';
    create function public.resolve_venue_primary_category(text, text, text[], text[]) returns jsonb
      language sql as $q$ select jsonb_build_object('category', $3[1], 'basis', 'provider_type') $q$;
    create table public.unified_tags (id uuid primary key default gen_random_uuid(), slug text unique,
      status text default 'active', merged_into_id uuid);
    create table public.venues (id uuid primary key, name text, address text, state text, postal_code text,
      website text, phone text, category text, hours jsonb, amenities text[], tags text[], duplicate_of_id uuid,
      enrichment_status jsonb, verified_by uuid, country text, country_id uuid, latitude numeric, longitude numeric);
    create table public.countries (id uuid primary key default gen_random_uuid(), code text unique);
    insert into public.countries (code) values ('DE'), ('GB');
    -- DE and GB are unambiguously inequivalent.
    create function public.geo_countries_equivalent(text, text) returns boolean
      language sql as 'select $1 = $2';
    create table public.tag_suggestions (entity_id uuid, entity_type text, tag_id uuid, suggested_tag_name text,
      source text, status text, confidence numeric, reason text, reviewed_at timestamptz,
      unique (entity_id, entity_type, suggested_tag_name));
    create table public.unified_tag_assignments (tag_id uuid, entity_id uuid, entity_type text,
      assignment_source text, evidence jsonb, reviewed_at timestamptz, unique (tag_id, entity_id, entity_type));
    create table public.entity_review_queue (entity_type text, entity_id uuid, field text,
      proposed_value jsonb, citations jsonb, confidence numeric, model text, status text);
    create function public._venue_merge_core(k uuid, d uuid, a uuid) returns jsonb language sql
      as 'update public.venues set duplicate_of_id = k where id = d returning ''{}''::jsonb';
    insert into public.unified_tags (slug) values ('cruising'), ('sauna');
    insert into public.venue_sources values ('${JAXX}', 'spartacus', '{}'), ('${MAN}', 'spartacus', '{}');
    insert into public.venues (id, name, address, postal_code, website, phone, category, hours, amenities, tags) values
      ('${JAXX}', 'The Jaxx Club', 'Sex Shops/Blue Movies', '10777', 'http://www.thejaxx.de', '+49302138103',
       'shop', '{"source":"spartacus"}', '{}', '{queer-friendly,sauna}'),
      ('${BELPER}', 'The Jaxx Club', '', 'DE56 1NP', null, null, 'club', null, '{}', null),
      ('${MAN}', 'Man Moviethek', 'Vereinstraße 22', '45127', null, null, 'bar', null, '{}', '{cruising}');
    update public.venues set country_id = (select id from public.countries where code = 'DE')
      where id in ('${JAXX}', '${MAN}');
    update public.venues set country_id = (select id from public.countries where code = 'GB')
      where id = '${BELPER}';
  `);
  await db.exec(guard);
  await db.exec(countryGuard);
  await db.exec(`create trigger zzzz_duplicate_country before insert or update of duplicate_of_id,country_id
    on public.venues for each row execute function public.assert_place_duplicate_country();`);
  await db.exec(`create trigger g before update of category on public.venues
    for each row execute function public.guard_venue_category_detail();`);
});

describe('The Jaxx compared with Google Maps', () => {
  it('corrects the Berlin row, preserves the incompatible Belper row and is idempotent', async () => {
    const belperBefore = await venue(BELPER);
    // Reproduce the exact previous deployment failure through its actual guard.
    await expect(
      db.query('select public._venue_merge_core($1, $2, null)', [JAXX, BELPER]),
    ).rejects.toMatchObject({ code: '23514', message: 'Cannot link venues duplicates across countries (GB versus DE)' });
    expect(await venue(BELPER)).toEqual(belperBefore);
    await db.exec(sql);
    const jaxx = await venue(JAXX);
    expect(jaxx).toMatchObject({
      name: 'The Jaxx',
      address: 'Motzstraße 19',
      state: 'Berlin',
      category: 'bar',
      amenities: ['beer', 'full-bar'],
      tags: ['queer-friendly', 'cruising'],
    });
    expect(await venue(BELPER)).toEqual(belperBefore);
    await db.exec(sql);
    expect(await venue(JAXX)).toEqual(jaxx);
    expect(await venue(BELPER)).toEqual(belperBefore);
    const q = await db.query('select status from public.entity_review_queue');
    expect(q.rows).toEqual([{ status: 'open' }]);
  });

  it('keeps the category against a later import and remembers that there is no sauna', async () => {
    await db.exec(sql);
    await db.exec(`update public.venues set category = 'shop'`);
    expect((await venue(JAXX)).category).toBe('bar');
    expect((await venue(MAN)).category).toBe('bar');
    const s = await db.query('select suggested_tag_name, status from public.tag_suggestions');
    expect(s.rows).toEqual([{ suggested_tag_name: 'sauna', status: 'rejected' }]);
  });

  it('applies the rest when a second row for the venue blocks name and address', async () => {
    await db.exec(`
      create function public.refuse() returns trigger language plpgsql as $q$
      begin raise unique_violation using message = 'Matching content already exists'; end $q$;
      create trigger z before update of name, address on public.venues
        for each row execute function public.refuse();
    `);
    await db.exec(sql);
    expect(await venue(JAXX)).toMatchObject({
      name: 'The Jaxx Club',
      address: 'Sex Shops/Blue Movies',
      state: 'Berlin',
      category: 'bar',
      hours: { source: 'google_maps' },
      tags: ['queer-friendly', 'cruising'],
    });
  });

  it('fails verification when a stale hours update is blocked', async () => {
    await db.exec(`
      create function public.keep_hours() returns trigger language plpgsql as $q$
      begin new.hours := old.hours; return new; end $q$;
      create trigger zz_keep_hours before update of hours on public.venues
        for each row execute function public.keep_hours();
    `);
    await expect(db.exec(sql)).rejects.toThrow('the-jaxx: stale hours still set');
  });

  it('fails verification when a stale category update is blocked', async () => {
    await db.exec(`
      create function public.keep_category() returns trigger language plpgsql as $q$
      begin new.category := old.category; return new; end $q$;
      create trigger zz_keep_category before update of category on public.venues
        for each row execute function public.keep_category();
    `);
    await expect(db.exec(sql)).rejects.toThrow('the-jaxx: category shop or tag sauna still set');
  });

  it('stores hours the site can evaluate past midnight', async () => {
    await db.exec(sql);
    const { hours } = await venue(JAXX);
    // Local time; 2027-01-10 is a Sunday.
    expect(isOpenNow(hours, new Date('2027-01-10T12:30:00'))).toBe(true);
    expect(isOpenNow(hours, new Date('2027-01-10T02:30:00'))).toBe(true);
    expect(isOpenNow(hours, new Date('2027-01-10T03:30:00'))).toBe(false);
  });

  it('keeps later edits and a rejected tag', async () => {
    await db.exec(`
      update public.venues set name = 'Jaxx', address = 'x', hours = '{"source":"website"}' where id = '${JAXX}';
      update public.venues set website = 'https://example.org' where id = '${BELPER}';
      insert into public.tag_suggestions (entity_id, entity_type, tag_id, suggested_tag_name, status)
        select '${JAXX}', 'venue', id, slug, 'rejected' from public.unified_tags where slug = 'cruising';
    `);
    await db.exec(sql);
    expect(await venue(JAXX)).toMatchObject({
      name: 'Jaxx',
      address: 'x',
      hours: { source: 'website' },
      tags: ['queer-friendly'],
    });
    expect((await venue(BELPER)).duplicate_of_id).toBeNull();
  });
});
