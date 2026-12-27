/**
 * Runs the migration in PGlite: a foreign venue loses the profile and the logo
 * copied from it, everything else stays, and a second run changes nothing.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const MIGRATION = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_split_collective_company_profiles.sql'))!,
  ),
  'utf8',
);

// Real pairs from the migration; the content is made up.
const PROFILE = '77dce072-e448-4335-ae01-60c423b117ec';
const FOREIGN = '0498cf20-0f72-4c41-ab2f-74a2119a50c9';
const FOREIGN_OWN_LOGO = '571898c7-7ec0-4937-9c0f-d242e5a36e4c';
const RELINKED = '4efa128a-94d9-44d7-9459-6ff690a7196c';
const OWN = '94f1c6f8-43f1-4ac1-bb53-9c518e7aae5a';
const OTHER_PROFILE = '00000000-0000-4000-8000-0000000000aa';
const SERVICE = '83f10402-b35c-4b83-9cc3-38cf79b27389';
const SERVICE_FOREIGN_MAIN = '76873403-9bbc-4af7-a7db-f8c47179ef49';
const MERGED_PROFILE = 'a4ff7eaf-487d-4163-8ff4-a65a65d899c2';
const MERGED = '8cedba82-1ca5-483d-8211-4118adfb23ca';
const SURVIVOR = '5d7acc92-0963-41f3-8d2a-0d898651afcf';

let db: PGlite;
const row = async (table: string, id: string) =>
  (await db.query<Record<string, unknown>>(`select * from public.${table} where id = '${id}'`))
    .rows[0];
const inherited = (org: string) =>
  JSON.stringify({ logo_inherited: { from: `organizations:${org}` }, geocode: 1 });

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create table public.organizations(id uuid primary key, slug text, name text, primary_venue_id uuid,
      roles text[], state text, cover_image_url text, logo_url text, field_provenance jsonb default '{}');
    create table public.venues(id uuid primary key, name text, organization_id uuid, duplicate_of_id uuid,
      logo_url text, logo_fetched_at timestamptz, enrichment_status jsonb);
    create table public.org_slug_redirects(old_slug text primary key, organization_id uuid);
    insert into public.organizations(id, slug, name, primary_venue_id, roles) values
      ('${PROFILE}', 'profile', 'Profile', '${OWN}', '{venue}'),
      ('${MERGED_PROFILE}', 'merged', 'Merged', '${MERGED}', '{venue}');
    insert into public.organizations values ('${SERVICE}', 'foreign-bar-org', 'Testing service',
      '${SERVICE_FOREIGN_MAIN}', '{support,venue}', 'Istanbul', 'cover', 'own-logo',
      '{"cover_image_url":{"from":"venues:${SERVICE_FOREIGN_MAIN}"},"source":{"name":"kept"}}');
    insert into public.venues values
      ('${OWN}', 'Own', '${PROFILE}', null, 'copied', now(), '${inherited(PROFILE)}'),
      ('${FOREIGN}', 'Foreign', '${PROFILE}', null, 'copied', now(), '${inherited(PROFILE)}'),
      ('${FOREIGN_OWN_LOGO}', 'Own logo', '${PROFILE}', null, 'mine', now(), '{"geocode":1}'),
      ('${RELINKED}', 'Corrected', '${OTHER_PROFILE}', null, 'mine', now(), '{}'),
      ('${SERVICE_FOREIGN_MAIN}', 'Bar', '${SERVICE}', null, null, null, null),
      ('${MERGED}', 'Merged', '${MERGED_PROFILE}', '${SURVIVOR}', null, null, null),
      ('${SURVIVOR}', 'Survivor', null, null, null, null, null);`);
  await db.exec(MIGRATION);
});

describe('split collective company profiles', () => {
  it('unlinks a foreign venue and removes only the copied logo', async () => {
    const venue = await row('venues', FOREIGN);
    expect(venue).toMatchObject({ name: 'Foreign', organization_id: null, logo_url: null });
    expect(venue.enrichment_status).toMatchObject({
      geocode: 1,
      logo_inherited_removed: { from: `organizations:${PROFILE}` },
    });
    expect(venue.enrichment_status).not.toHaveProperty('logo_inherited');
    expect(await row('venues', FOREIGN_OWN_LOGO)).toMatchObject({
      organization_id: null,
      logo_url: 'mine',
    });
  });

  it('keeps the main venue and a link corrected in the meantime', async () => {
    expect(await row('venues', OWN)).toMatchObject({
      organization_id: PROFILE,
      logo_url: 'copied',
    });
    expect(await row('organizations', PROFILE)).toMatchObject({ primary_venue_id: OWN });
    expect(await row('venues', RELINKED)).toMatchObject({ organization_id: OTHER_PROFILE });
  });

  it('gives the testing service its own address and drops what came from the bar', async () => {
    expect(await row('organizations', SERVICE)).toMatchObject({
      name: 'Testing service',
      slug: 'bahcesehir-universitesi-gonullu-danismanlik-ve-test-merkezi',
      primary_venue_id: null,
      roles: ['support'],
      cover_image_url: null,
      logo_url: 'own-logo',
      field_provenance: { source: { name: 'kept' } },
    });
    expect((await db.query('select * from public.org_slug_redirects')).rows).toEqual([
      { old_slug: 'foreign-bar-org', organization_id: SERVICE },
    ]);
  });

  it('follows a merged main venue to the surviving one', async () => {
    expect(await row('organizations', MERGED_PROFILE)).toMatchObject({
      primary_venue_id: SURVIVOR,
    });
    expect(await row('venues', SURVIVOR)).toMatchObject({ organization_id: MERGED_PROFILE });
  });

  it('changes nothing on a second run', async () => {
    const state = async () =>
      JSON.stringify([
        (await db.query('select * from public.venues order by id')).rows,
        (await db.query('select * from public.organizations order by id')).rows,
        (await db.query('select * from public.org_slug_redirects')).rows,
      ]);
    const before = await state();
    await db.exec(MIGRATION);
    expect(await state()).toBe(before);
  });
});
