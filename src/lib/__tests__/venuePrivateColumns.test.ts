// Runs the column lockdown and *_venue_private_columns in PGlite as the API roles.
// The tables and the list function are minimal stand-ins; the lockdown functions, the
// view rewrite and the patches are the real migration text.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRIVATE_COLUMNS, rewriteSelect } from '@/integrations/supabase/privateColumns';

const dir = resolve(process.cwd(), 'supabase/migrations');
const read = (f: string) => readFileSync(resolve(dir, f), 'utf8');
const migration = read(readdirSync(dir).find((f) => f.endsWith('_venue_private_columns.sql'))!);
const lockdown = read('99991798713605_entity_email_column_lockdown.sql');
const part = (from: string, to: string) => {
  const i = lockdown.indexOf(from);
  const j = lockdown.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error(`not found: ${from}`);
  return lockdown.slice(i, j);
};

const PRIVATE = [
  'email',
  'email_lower',
  'verified_by',
  'verification_source',
  'verification_evidence',
];
const STAFF = '00000000-0000-4000-8000-000000000001';
const db = new PGlite();

async function as<T>(role: string, sql: string) {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec('reset role');
  }
}

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private;
    grant usage on schema public, api_private to anon, authenticated, service_role;
    create table public.venues (
      id int primary key, name text, email text, email_lower text, verified boolean,
      verified_at timestamptz, verified_by uuid, verification_source text,
      verification_evidence jsonb not null default '{}', tags text[], organization_id uuid);
    create table public.organizations (id uuid primary key, name text, email text);
    create table public.hotels (id int primary key, name text, email text);
    create table public.cities (id int primary key);
    insert into public.venues values (1, 'Bar', 'a@example.org', 'a@example.org', true, now(),
      '${STAFF}', 'phone call', '{"note":"internal"}', '{bar}', '${STAFF}');
    grant select on public.venues, public.organizations, public.hotels to anon, authenticated, service_role;
    create view public.venue_catalog_public with (security_invoker = true) as
      select v.id, v.name, v.verified, v.verified_at, v.verified_by, v.verification_source,
        v.verification_evidence, v.tags, r.tier as quality_tier
      from public.venues v cross join (select 'listed'::text as tier) r where v.name is not null;
    grant select on public.venue_catalog_public to anon, authenticated;
    create function public.venue_catalog_public(c public.cities) returns setof public.venue_catalog_public
      language sql stable as 'select * from public.venue_catalog_public';
    create function api_private.organization_venues(p_org_id uuid) returns setof public.venues
      language sql stable security definer as 'select * from public.venues v where v.organization_id = $1';
    create function api_private.get_venues_by_tag(tag_values text[], max_results integer) returns setof public.venues
      language sql stable security definer as 'select * from public.venues where tags && $1 limit $2';
    create function api_private.rpc_venues_ranked(a uuid, b numeric, c numeric, d jsonb, e text, f integer, g integer, h boolean)
      returns table(venue jsonb, score numeric) language plpgsql stable security definer as $f$
    begin
      return query
      with paged as (select v.id, 1::numeric as relevance from public.venues v)
      SELECT to_jsonb(v), p.relevance
      FROM paged p JOIN public.venues v ON v.id = p.id;
    end $f$;
  `);
  await db.exec(
    part(
      'create or replace function api_private.entity_public_columns',
      '-- 4. venue_catalog_public',
    ),
  );
  await db.exec(
    part('create or replace function public.readable_columns', '-- 10. Staff read path'),
  );
  await db.exec(
    part('create or replace function public.entity_email_exposure', '-- 12. Postconditions'),
  );
  // A database restored from a dump has no event triggers; the migration must still apply.
  await db.exec(`begin; drop event trigger entity_email_grant_guard; ${migration} rollback;`);
  await db.exec(`begin; ${migration} commit;`);
}, 60_000);
afterAll(() => db.close());

describe('venue private columns', () => {
  it.each(['anon', 'authenticated'])('hides them from %s but keeps the date', async (role) => {
    for (const col of PRIVATE)
      await expect(as(role, `select ${col} from public.venues`)).rejects.toThrow(
        /permission denied/,
      );
    expect(
      await as(role, 'select name, verified, verified_at is not null dated from public.venues'),
    ).toEqual([{ name: 'Bar', verified: true, dated: true }]);
  });

  it('keeps them readable for the pipelines', async () => {
    expect(await as('service_role', 'select verified_by from public.venues')).toEqual([
      { verified_by: STAFF },
    ]);
  });

  it('keeps the public catalogue view and its relationship working without them', async () => {
    const [row] = await as<Record<string, unknown>>(
      'anon',
      'select * from public.venue_catalog_public',
    );
    expect(row).toMatchObject({ name: 'Bar', quality_tier: 'listed' });
    for (const col of PRIVATE) expect(row).not.toHaveProperty(col);
    const fns = await db.query("select 1 from pg_proc where proname = 'venue_catalog_public'");
    expect(fns.rows).toHaveLength(1);
  });

  it('strips them from definer functions that return whole rows', async () => {
    const [ranked] = await as<{ venue: Record<string, unknown> }>(
      'anon',
      'select venue from api_private.rpc_venues_ranked(null,null,null,null,null,1,0,true)',
    );
    expect(ranked.venue.name).toBe('Bar');
    for (const col of PRIVATE) expect(ranked.venue).not.toHaveProperty(col);
    for (const call of [`organization_venues('${STAFF}')`, `get_venues_by_tag('{bar}', 5)`]) {
      const [row] = await as<Record<string, unknown>>(
        'authenticated',
        `select * from public.${call}`,
      );
      expect(row.name).toBe('Bar');
      for (const col of PRIVATE) expect(row[col]).toBeNull();
    }
  });

  it('reports a list function that returns whole rows again', async () => {
    const exposure = async () =>
      (
        await db.query<{ kind: string }>('select kind from public.entity_email_exposure()')
      ).rows.map((r) => r.kind);
    expect(await exposure()).toEqual([]);
    await db.exec('begin');
    await db.exec(`do $$ begin execute regexp_replace(pg_get_functiondef('api_private.rpc_venues_ranked'::regproc),
      'to_jsonb\\(v\\) - array\\[[^]]*\\]::text\\[\\],', 'to_jsonb(v),'); end $$`);
    expect(await exposure()).toEqual(['definer_row']);
    await db.exec('rollback');
  });

  it('re-applies the grant after a blanket GRANT', async () => {
    await db.exec('grant select on public.venues to anon');
    await expect(as('anon', 'select verified_by from public.venues')).rejects.toThrow(
      /permission denied/,
    );
  });

  it('matches the list the browser client rewrites', () => {
    expect([...PRIVATE_COLUMNS.venues].sort()).toEqual([...PRIVATE].sort());
    expect(rewriteSelect('venues', '*,verified_by', ['id', 'name'])).toBe('id,name');
  });
});
