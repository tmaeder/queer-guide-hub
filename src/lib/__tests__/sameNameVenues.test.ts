/**
 * Runs the migration in PGlite with stand-ins for the merge functions. Checks
 * that namesakes are separated, foreign contact data goes, corrections made in
 * the meantime stay, and a second run changes nothing.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const MIGRATION = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_same_name_venues_are_different_businesses.sql'))!,
  ),
  'utf8',
);

// Real ids from the migration; the content is made up.
const PROFILE = 'd5e5ee94-6d8a-4acf-9993-5509034b9893';
const NAMESAKE = 'b6182614-4f9a-459f-a9fd-b5abdeae6b47';
const OWN = '8213863c-2952-4e96-8775-021e72163c4c';
const SOURCE = '8b5dd540-b100-4bf0-9e7b-a7a9d07cc6dd';
const LOGO_PROFILE = '304baee8-92ae-4567-bd1a-a66f5b18fc5d';
const LOGO_VENUE = '4c288414-b664-4418-8f63-e5a59eb21b5a';
const CORRECTED = 'f2462e96-64e5-4ddd-95e0-da4482756611';
const NO_EVIDENCE = '91a3fc4d-bea6-4031-8b34-e9670b096e22';
const PROTECTED = 'c7ba16c0-a859-4ec9-a365-4dd09833a8a4';
const PROTECTED_COPY = 'acbcd915-a6c8-4b2c-9935-0ae246c810a3';
const CAFE = '32a5f4e6-4603-4f73-8742-faae88f54eb6';
const CAFE_COPY = '648a123c-08c0-4424-ad64-796f3a6460d0';
const OTHER_CITY = '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1';
const WRONG_MERGE = 'ac446229-b4af-40eb-9c1d-ef9ef6e3934f';
const AUDIT = 'b0f99cf9-5ed9-45c0-aedb-e241a4980cad';

let db: PGlite;
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const venue = async (id: string) =>
  (await rows(`select * from public.venues where id = '${id}'`))[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create table public.organizations(id uuid primary key, primary_venue_id uuid, address text, website text,
      website_domain text, phone text, field_provenance jsonb default '{}');
    create table public.venues(id uuid primary key, organization_id uuid, duplicate_of_id uuid, address text,
      website text, website_domain text, phone text, description text, star_rating numeric, category text,
      latitude numeric, longitude numeric, logo_url text, logo_fetched_at timestamptz, enrichment_status jsonb,
      review_status text default 'approved', needs_attention boolean, safety_gated boolean default false);
    create table public.venue_sources(id uuid primary key, venue_id uuid, is_primary boolean);
    create table public.venue_slug_redirects(old_slug text primary key,
      venue_id uuid references public.venues);
    create table public.entity_merge_audit(id uuid primary key, undone_at timestamptz);
    create function gate() returns trigger language plpgsql as $$ begin
      if new.category = 'cruising' then new.safety_gated := true; new.address := null; end if; return new; end $$;
    create trigger gate before insert or update on public.venues for each row execute function gate();
    create function public.unmerge_entities(uuid, boolean) returns void language sql as
      'update public.entity_merge_audit set undone_at = now() where id = $1';
    create function public._venue_merge_core(uuid, uuid, uuid) returns void language sql as
      'update public.venues set duplicate_of_id = $1 where id = $2 or duplicate_of_id = $2';
    insert into public.entity_merge_audit values ('${AUDIT}', null);
    insert into public.organizations(id, primary_venue_id) values
      ('${PROFILE}', '${NAMESAKE}'), ('${LOGO_PROFILE}', null);
    insert into public.venues(id, organization_id, address, website, phone, category, logo_url, enrichment_status) values
      ('${NAMESAKE}', '${PROFILE}', 'foreign', 'foreign', '+541147799396', 'bar', null, null),
      ('${OWN}', '${PROFILE}', 'own', null, null, 'club', null, null),
      ('${LOGO_VENUE}', '${LOGO_PROFILE}', 'own', null, null, 'bar', 'copied',
        '{"logo_inherited":{"from":"organizations:${LOGO_PROFILE}"},"geocode":1}'),
      ('${CORRECTED}', null, 'corrected', 'corrected', '+52', 'club', null, null),
      ('${NO_EVIDENCE}', null, '', null, null, 'other', null, null),
      ('${PROTECTED}', null, 'street', null, null, 'bar', null, '{"category_backfill":{"status":"review"}}'),
      ('${PROTECTED_COPY}', null, null, null, null, 'sauna', null, null),
      ('${CAFE}', null, 'cafe', null, null, 'bar', null, null),
      ('${CAFE_COPY}', null, 'foreign', null, null, 'bar', null, null),
      ('${OTHER_CITY}', null, 'other city', null, null, 'bar', null, null),
      ('${WRONG_MERGE}', null, 'other city', null, null, 'bar', null, null);
    update public.venues set duplicate_of_id = '${CAFE_COPY}' where id = '${WRONG_MERGE}';
    insert into public.venue_sources values ('${SOURCE}', '${NAMESAKE}', true);
    insert into public.venue_slug_redirects values ('partners-3', '${CAFE_COPY}'), ('older', '${CAFE_COPY}');`);
  await db.exec(MIGRATION);
});

describe('venues that only share a name', () => {
  it('separates the namesake and points the profile at its own venue', async () => {
    expect(await venue(NAMESAKE)).toMatchObject({
      organization_id: null,
      address: 'Rozanova St., 4',
      website: null,
      phone: null,
    });
    expect(await venue(OWN)).toMatchObject({ organization_id: PROFILE, address: 'own' });
    expect(
      (await rows(`select primary_venue_id from public.organizations where id = '${PROFILE}'`))[0],
    ).toEqual({ primary_venue_id: OWN });
    expect((await rows('select venue_id, is_primary from public.venue_sources'))[0]).toEqual({
      venue_id: OWN,
      is_primary: false,
    });
  });

  it('removes a copied logo', async () => {
    const row = await venue(LOGO_VENUE);
    expect(row).toMatchObject({ organization_id: null, logo_url: null });
    expect(row.enrichment_status).toMatchObject({ geocode: 1, logo_inherited_removed: {} });
    expect(row.enrichment_status).not.toHaveProperty('logo_inherited');
  });

  it('keeps contact data corrected in the meantime', async () => {
    expect(await venue(CORRECTED)).toMatchObject({ address: 'corrected', phone: '+52' });
  });

  it('protects the cruising venue before merging its copy', async () => {
    const row = await venue(PROTECTED);
    expect(row).toMatchObject({ category: 'cruising', safety_gated: true, address: null });
    expect(row.enrichment_status).toMatchObject({
      category_backfill: { applied: 'cruising', decided_by: 'owner' },
    });
    expect(await venue(PROTECTED_COPY)).toMatchObject({ duplicate_of_id: PROTECTED });
  });

  it('merges the real duplicate and frees the record of the other city', async () => {
    expect(await venue(CAFE_COPY)).toMatchObject({ duplicate_of_id: CAFE });
    expect(await venue(WRONG_MERGE)).toMatchObject({ duplicate_of_id: OTHER_CITY });
    expect(await rows('select * from public.venue_slug_redirects order by old_slug')).toEqual([
      { old_slug: 'older', venue_id: CAFE },
      { old_slug: 'partners-3', venue_id: OTHER_CITY },
    ]);
  });

  it('archives the venue without evidence and undoes the wrong profile merge', async () => {
    expect(await venue(NO_EVIDENCE)).toMatchObject({ review_status: 'archived' });
    expect(
      (await rows('select undone_at from public.entity_merge_audit'))[0].undone_at,
    ).not.toBeNull();
  });

  it('runs where only a part of the venues exists', async () => {
    await db.exec(`truncate public.venues, public.venue_slug_redirects, public.venue_sources;
      insert into public.venues(id) values ('${CAFE_COPY}'), ('${NAMESAKE}');
      insert into public.venues(id, duplicate_of_id) values ('${WRONG_MERGE}', '${CAFE_COPY}');
      insert into public.venue_sources values ('${SOURCE}', '${NAMESAKE}', true);
      insert into public.venue_slug_redirects values ('partners-3', '${CAFE_COPY}');`);
    await db.exec(MIGRATION);
    expect(await rows('select venue_id from public.venue_slug_redirects')).toEqual([
      { venue_id: CAFE_COPY },
    ]);
    expect(await rows('select venue_id from public.venue_sources')).toEqual([
      { venue_id: NAMESAKE },
    ]);
    expect(await venue(WRONG_MERGE)).toMatchObject({ duplicate_of_id: CAFE_COPY });
  });

  it('changes nothing on a second run', async () => {
    const state = async () =>
      JSON.stringify([
        await rows('select * from public.venues order by id'),
        await rows('select * from public.organizations order by id'),
        await rows('select * from public.venue_slug_redirects order by old_slug'),
        await rows('select * from public.venue_sources'),
      ]);
    const before = await state();
    await db.exec(MIGRATION);
    expect(await state()).toBe(before);
  });
});
