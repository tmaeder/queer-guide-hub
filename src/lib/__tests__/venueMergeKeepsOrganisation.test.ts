/** Merging a linked venue into an unlinked one must keep the organisation, and unmerging must give it back. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const files = readdirSync(DIR).sort();
const MIGRATION = readFileSync(
  join(
    DIR,
    files.find((f) => f.endsWith('_venue_merge_keeps_organisation.sql'))!,
  ),
  'utf8',
);
/** The newest full definition in the repo, i.e. the function the migration patches. */
const latest = (name: string) => {
  const re = new RegExp(
    `create or replace function public\\.${name}\\([\\s\\S]*?as (\\$\\w*\\$)[\\s\\S]*?\\1;`,
    'i',
  );
  for (const f of [...files].reverse()) {
    if (!f.endsWith('.sql')) continue;
    const hit = re.exec(readFileSync(join(DIR, f), 'utf8'));
    if (hit) return hit[0];
  }
  throw new Error(`${name} not found`);
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [KEEP, DROP, ORG, OTHER_ORG] = [id(1), id(2), id(3), id(4)];
let db: PGlite;
const rows = async (sql: string) => (await db.query(sql, [], { rowMode: 'array' })).rows;
const link = () =>
  rows(`select v.organization_id, o.primary_venue_id from venues v, organizations o
    where v.id = '${KEEP}' and o.id = '${ORG}'`);
const merge = async () => {
  const [[audit]] = (await rows(
    `select public._venue_merge_core('${KEEP}','${DROP}',null)->>'audit_id'`,
  )) as string[][];
  return audit;
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select '${id(9)}'::uuid $$;
    create table public.user_roles(user_id uuid, role text);
    insert into public.user_roles values ('${id(9)}','admin');
    create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql as
      $$ select (abs($1-$3)+abs($2-$4))*100000 $$;
    create table public.organizations(id uuid primary key, name text, status text default 'active',
      duplicate_of_id uuid, primary_venue_id uuid, country_id uuid);
    create table public.venues(id uuid primary key default gen_random_uuid(), name text, slug text, duplicate_of_id uuid,
      organization_id uuid, city_id uuid, country_id uuid, latitude numeric, longitude numeric,
      review_status text default 'approved', closure_status text default 'open', closure_source text,
      updated_at timestamptz);
    create table public.venue_slug_redirects(old_slug text primary key, venue_id uuid);
    create table public.venue_merge_audit(id uuid primary key default gen_random_uuid(), keep_id uuid, drop_id uuid,
      actor uuid, reparented jsonb, details jsonb, undone_at timestamptz, created_at timestamptz default now());
    create table public.venue_personal_visits(user_id uuid, venue_id uuid);
    create table public.guide_picks(id uuid, guide_id uuid, entity_type text, entity_id uuid);
    create table public.venue_reviews(id uuid, user_id uuid, venue_id uuid);
    create table public.venue_sources(id uuid, venue_id uuid, source_slug text, source_entity_id text);
  `);
  for (const t of ['events', 'festivals', 'marketplace_listings', 'trip_places', 'venue_checkins'])
    await db.exec(`create table public.${t}(id uuid, venue_id uuid)`);
  await db.exec(latest('_venue_merge_core'));
  await db.exec(latest('unmerge_venues'));
  await db.exec('alter function public.unmerge_venues(uuid, boolean) set schema api_private');
  await db.exec(`begin;${MIGRATION}commit;`);
});

beforeEach(async () => {
  await db.exec(`truncate venues, organizations, venue_merge_audit, venue_slug_redirects;
    insert into venues(id,name,slug) values ('${KEEP}','Bar','bar'),('${DROP}','Bar','bar-1');
    insert into organizations(id,name,primary_venue_id) values ('${ORG}','Bar','${DROP}'),('${OTHER_ORG}','Other',null);
    update venues set organization_id='${ORG}' where id='${DROP}';`);
});

describe('venue merge', () => {
  it('hands the organisation to the survivor and takes it back on unmerge', async () => {
    const audit = await merge();
    expect(await link()).toEqual([[ORG, KEEP]]);
    await db.exec(`select api_private.unmerge_venues('${audit}')`);
    expect(await link()).toEqual([[null, DROP]]);
    expect(await rows(`select organization_id from venues where id='${DROP}'`)).toEqual([[ORG]]);
  });

  it("never replaces the survivor's own organisation", async () => {
    await db.exec(`update venues set organization_id='${OTHER_ORG}' where id='${KEEP}'`);
    const audit = await merge();
    expect(await link()).toEqual([[OTHER_ORG, DROP]]);
    await db.exec(`select api_private.unmerge_venues('${audit}')`);
    expect(await link()).toEqual([[OTHER_ORG, DROP]]);
  });
});

describe('repair of earlier merges', () => {
  const repair = async (setup: string) => {
    await db.exec(`update venues set duplicate_of_id='${KEEP}' where id='${DROP}'; ${setup}`);
    await db.exec(`begin;${MIGRATION}commit;`);
    return link();
  };
  const at = (metres: number) =>
    `update venues set latitude=1, longitude=1; update venues set latitude=1+${metres / 100000} where id='${KEEP}';`;

  it('links the only venue again when it is the same place', async () => {
    expect(await repair(at(100))).toEqual([[ORG, KEEP]]);
  });
  it.each([
    ['the survivor is far away', at(9000)],
    ['the names differ', `${at(100)} update organizations set name='Unrelated' where id='${ORG}';`],
    [
      'the organisation has another venue',
      `${at(100)} insert into venues(name,organization_id) values('Second','${ORG}');`,
    ],
  ])('leaves it alone when %s', async (_label, setup) => {
    expect(await repair(setup)).toEqual([[null, DROP]]);
  });
});
