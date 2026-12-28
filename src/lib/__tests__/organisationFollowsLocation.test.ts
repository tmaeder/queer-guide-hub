/**
 * First edit of an unlinked venue: opening creates nothing, saving creates one
 * profile together with the location edits, closing and text corrections reach
 * it. Runs the migration and the real cms_organisation_* functions in PGlite.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const file = (suffix: string) =>
  readFileSync(
    join(
      DIR,
      readdirSync(DIR).find((f) => f.endsWith(suffix))!,
    ),
    'utf8',
  );
const fn = (sql: string, name: string) => {
  const hit = new RegExp(
    `create or replace function public\\.${name}\\([\\s\\S]*?as (\\$\\w*\\$)[\\s\\S]*?\\1;`,
    'i',
  ).exec(sql);
  if (!hit) throw new Error(`${name} not found`);
  return hit[0];
};
const MIGRATION = file('_organisation_follows_its_location.sql');
const UNIFIED = file('_unified_organisation_content_type.sql');
const FIELDS = file('_cms_location_address_fields.sql');
const CLOSURE = file('_location_closure_reference.sql');

const VENUE = '00000000-0000-4000-8000-000000000001';
const SECOND = '00000000-0000-4000-8000-000000000002';
const UNSOURCED = 'Pizzeria. The staff is gay.';

const SHARED = `name text, slug text, description text, address text, state text, postal_code text,
  latitude float8, longitude float8, city_id uuid, country_id uuid, phone text, email text,
  website text, website_domain text, logo_url text, images text[] default '{}', tags text[] default '{}',
  target_groups text[] default '{}', safety_gated boolean default false, duplicate_of_id uuid,
  needs_attention boolean default false, created_at timestamptz default now(), updated_at timestamptz default now()`;

let db: PGlite;
const one = async <T>(sql: string) =>
  Object.values((await db.query<Record<string, unknown>>(sql)).rows[0] ?? {})[0] as T;
const lit = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
type Row = Record<string, unknown> & { id: string; _locations: Record<string, unknown>[] };
const open = () =>
  one<{ organisation_id?: string; draft?: Row }>(
    `select public.cms_venue_editor_record('${VENUE}')`,
  );
const save = (record: Row, edit: Record<string, unknown> = {}, org: string | null = null) => {
  const { _locations, ...data } = record;
  return one<Row>(`select api_private.cms_organisation_save(${org ? `'${org}'` : 'null'},
    ${lit(org ? {} : data)}, ${lit([{ ..._locations[0], ...edit }])},
    ${org ? `'${String(record.updated_at)}'` : 'null'})`);
};
const profiles = () => one<number>('select count(*)::int from public.organizations');
const profile = async () =>
  (
    await db.query<Record<string, unknown>>(
      'select status, description, tags, is_defunct, field_provenance from public.organizations',
    )
  ).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as 'select null::uuid';
    create type public.app_role as enum ('admin','moderator');
    create type public.cms_workflow_state as enum ('draft','review','published','archived');
    create type public.cms_visibility_level as enum ('public','private');
    create function public.has_any_role_jwt(public.app_role[]) returns boolean language sql as 'select true';
    create function public.assert_admin_or_internal() returns void language sql as 'select';
    create function public.generate_slug(text) returns text language sql as $$ select replace(lower($1),' ','-') $$;
    create function public.org_normalize_domain(text) returns text language sql immutable as
      $$ select nullif(split_part(regexp_replace(coalesce($1,''),'^https?://(www\\.)?',''),'/',1),'') $$;
    create table public.countries(id uuid, code text, name text);
    create table public.location_closure_statuses(slug text, counts_as_closed boolean);
    insert into public.location_closure_statuses values ('open',false),('unknown',false),
      ('presumed_closed',true),('temporarily_closed',true),('permanently_closed',true),
      ('relocated',true),('renamed',true),('demolished',true);
    create table public.organizations(id uuid primary key default gen_random_uuid(), ${SHARED},
      legal_name text, editorial_hook text, editorial_long text, social jsonb, roles text[],
      cover_image_url text, status text default 'active', founded_at date, dissolved_at date,
      is_defunct boolean default false, eligibility text, cost text, claim_status text default 'unclaimed',
      primary_venue_id uuid, field_provenance jsonb default '{}');
    create table public.venues(id uuid primary key default gen_random_uuid(), ${SHARED},
      category text, city text, country text, organization_id uuid, created_by uuid,
      review_status text default 'approved', closure_status text default 'open',
      closed_at timestamptz, closed_on date, closure_source text, seo_indexable boolean default true);
    create table public.cms_content_metadata(source_table text, source_id uuid, workflow_state public.cms_workflow_state,
      visibility_level public.cms_visibility_level, last_edited_by uuid, last_edited_at timestamptz,
      updated_at timestamptz, unique(source_table, source_id));
    create table public.hotels(organization_id uuid, duplicate_of_id uuid);
    create table public.marketplace_merchants(organization_id uuid);
    create table public.marketplace_brands(organization_id uuid);
    create table public.affiliate_partners(organization_id uuid);
    create table public.news_sources(id uuid, organization_id uuid);
    create table public.content_revisions(source_table text, source_id uuid, changed_fields text[], before jsonb);
    create function api_private.get_organization(p_slug text) returns jsonb language sql stable set search_path to 'public' as $$
      select to_jsonb(o) || jsonb_build_object(
        'article_count', (select count(*) from news_sources s where s.organization_id = o.id))
      from organizations o where o.slug = p_slug and o.status = 'active' $$;
  `);
  await db.exec(fn(CLOSURE, 'venues_closure_sync'));
  for (const name of ['cms_organisation_patch', 'cms_organisation_read', 'cms_organisation_save'])
    await db.exec(fn(UNIFIED, name));
  await db.exec(fn(UNIFIED, 'cms_organisation_status_sync'));
  await db.exec(fn(UNIFIED, 'cms_organisation_workflow_sync'));
  await db.exec(`
    alter function public.cms_organisation_save(uuid,jsonb,jsonb,timestamptz) set schema api_private;
    create trigger venues_zz_closure_sync before insert or update of closure_status, closed_at
      on public.venues for each row execute function public.venues_closure_sync();
    create trigger cms_organisation_status_sync after insert or update of status
      on public.organizations for each row execute function public.cms_organisation_status_sync();
    create trigger cms_organisation_workflow_sync after insert or update of workflow_state, visibility_level
      on public.cms_content_metadata for each row execute function public.cms_organisation_workflow_sync();
  `);
  await db.exec(`begin;${FIELDS}commit;`);
  await db.exec(`begin;${MIGRATION}commit;`);
});

beforeEach(async () => {
  await db.exec(`
    truncate public.venues, public.organizations, public.cms_content_metadata, public.marketplace_brands;
    insert into public.venues(id, name, slug, description, tags, address, website) values
      ('${VENUE}','Little Place','little-place','${UNSOURCED}','{pizza}','1 Street','https://little.example');
  `);
});

describe('first edit of an unlinked venue', () => {
  it('opens as an unsaved draft and writes nothing', async () => {
    const before = await one('select to_jsonb(v) from public.venues v');
    const { draft, organisation_id } = await open();
    expect(organisation_id).toBeUndefined();
    expect(draft).toMatchObject({ name: 'Little Place', roles: ['venue'], status: 'active' });
    expect(draft!._locations).toHaveLength(1);
    // Claims about the location are edited on the location, not proposed twice.
    for (const key of ['description', 'tags', 'target_groups'])
      expect(draft).not.toHaveProperty(key);
    expect(await profiles()).toBe(0);
    expect(await one('select to_jsonb(v) from public.venues v')).toEqual(before);
  });

  it('corrects the text once, without a second copy', async () => {
    const saved = await save((await open()).draft!, { description: 'Pizzeria.' });
    expect(await profiles()).toBe(1);
    expect(saved._locations[0]).toMatchObject({ id: VENUE, description: 'Pizzeria.' });
    expect(await profile()).toMatchObject({ status: 'active', description: null });
    expect(await one(`select to_jsonb(o)::text from public.organizations o`)).not.toContain('gay');
    // The public profile shows the corrected location text.
    expect(
      await one(`select api_private.get_organization(slug)->>'description' from organizations`),
    ).toBe('Pizzeria.');
    expect(await open()).toEqual({ organisation_id: saved.id });
    expect(await profiles()).toBe(1);
  });

  it('closing in the first save never publishes the profile', async () => {
    const saved = await save((await open()).draft!, { closure_status: 'permanently_closed' });
    expect(saved.status).toBe('archived');
    // A closed location does not prove that the business was dissolved.
    expect(saved.is_defunct).toBe(false);
    expect(await one('select workflow_state::text from cms_content_metadata')).toBe('archived');

    const reopened = await save(saved, { closure_status: 'open' }, saved.id);
    expect(reopened.status).toBe('active');
    expect(reopened.field_provenance).not.toHaveProperty('location_closure');
    expect(await one('select workflow_state::text from cms_content_metadata')).toBe('published');
    expect(await profiles()).toBe(1);
  });

  it('opens an already closed venue as archived', async () => {
    await db.exec(`update public.venues set closure_status = 'permanently_closed'`);
    const { draft } = await open();
    expect(draft!.status).toBe('archived');
    expect((await save(draft!, { description: 'Closed in 2024.' })).status).toBe('archived');
  });

  it('rejects the whole save when the location changed or was linked meanwhile', async () => {
    const { draft } = await open();
    await db.exec(`update public.venues set updated_at = now() + interval '1 hour'`);
    await expect(save(draft!, { description: 'Pizzeria.' })).rejects.toThrow(/modified/);
    expect(await profiles()).toBe(0);
    await db.exec(`select public.cms_venue_organisation_core('${VENUE}')`);
    await expect(save(draft!)).rejects.toThrow(/linked to an organisation/);
    expect(await profiles()).toBe(1);
  });
});

describe('profiles that already exist', () => {
  const link = () => db.exec(`select public.cms_venue_organisation_core('${VENUE}')`);

  it('the backfill path copies no claims and does not publish a closed venue', async () => {
    await db.exec(`update public.venues set closure_status = 'permanently_closed'`);
    await link();
    expect(await profile()).toMatchObject({ status: 'archived', description: null, tags: [] });
  });

  it('an identical copy follows a correction, an own text does not', async () => {
    await link();
    await db.exec(`update public.organizations set description = '${UNSOURCED}'`);
    await db.exec(`update public.venues set description = 'Pizzeria.'`);
    expect((await profile()).description).toBe('Pizzeria.');
    await db.exec(`update public.organizations set description = 'Own text.'`);
    await db.exec(`update public.venues set description = 'Pizza by the slice.'`);
    expect((await profile()).description).toBe('Own text.');
  });

  it.each([
    [
      'another open location',
      `insert into venues(id,name,organization_id) select '${SECOND}','Second',id from organizations`,
    ],
    [
      'an open location whose link was lost in a merge',
      `insert into venues(id,name) values('${SECOND}','New address');
       insert into venues(name,organization_id,duplicate_of_id) select 'Merged',id,'${SECOND}' from organizations`,
    ],
    ['another role', `update organizations set roles = '{venue,support}'`],
    ['a claimed profile', `update organizations set claim_status = 'claimed'`],
    ['a linked brand', `insert into marketplace_brands select id from organizations`],
  ])('stays public with %s', async (_label, setup) => {
    await link();
    await db.exec(setup);
    await db.exec(
      `update public.venues set closure_status = 'permanently_closed' where id = '${VENUE}'`,
    );
    expect((await profile()).status).toBe('active');
  });

  it.each(['temporarily_closed', 'relocated', 'renamed'])(
    'stays public when %s',
    async (status) => {
      await link();
      await db.exec(`update public.venues set closure_status = '${status}'`);
      expect((await profile()).status).toBe('active');
    },
  );

  it('keeps a later human decision', async () => {
    await link();
    await db.exec(`update public.venues set closure_status = 'permanently_closed'`);
    await db.exec(`update public.organizations set status = 'active'`);
    await db.exec(`update public.venues set description = 'x', closure_status = 'demolished'`);
    expect((await profile()).status).toBe('active');
  });
});
