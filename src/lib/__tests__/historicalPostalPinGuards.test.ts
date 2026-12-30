// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const migration = (name: string) => read('supabase/migrations/' + name + '.sql');

async function withSyntheticDb(run: (db: PGlite) => Promise<void>) {
  const db = new PGlite();
  try {
    // In-memory disposable PostgreSQL only. Never resolve a project URL, use
    // credentials, or read/write actual venue, review, or event records.
    await db.exec(
      'create schema api_private; create role anon; create role authenticated; create role service_role bypassrls;',
    );
    await run(db);
  } finally {
    await db.close();
  }
}

it('retains the original explicit-postal-address regression on an isolated synthetic resolver', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      -- Independent fixture for the existing resolver's exact patch anchor.
      create function api_private.verified_postal_locality(text,text,text,jsonb) returns boolean language sql as $fn$ select false $fn$;
      create function api_private.reconcile_city_links() returns jsonb language plpgsql as $fn$
      declare n record; c record; accepted boolean;
      begin
        select 'Warren'::text name,'44484'::text postal_code,'123 Synthetic Street, Warren, OH 44484'::text address,'US-OH'::text region_code into n;
        select '{"verified_settlement":{"postal_code":"44484","locality":"Warren","region":"US-OH","geonames_id":5175865}}'::jsonb field_provenance into c;
        accepted:=api_private.verified_postal_locality(n.name,n.postal_code,n.address,c.field_provenance->'verified_postal_locality');
        return jsonb_build_object('accepted',accepted);
      end $fn$;
    `);
    await db.exec(migration('20261230161624_explicit_postal_addresses'));
    await db.exec(read('supabase/tests/explicit_postal_addresses.sql'));
    expect((await db.query('select api_private.reconcile_city_links() as result')).rows).toEqual([
      { result: { accepted: true } },
    ]);
  });
}, 60_000);

it('retains the original country-event-pin regression on synthetic public cities and events', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.countries(id uuid primary key, name text, code text, latitude numeric, longitude numeric);
      create table public.cities(id uuid primary key, name text,country_id uuid,region_name text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text,region_code text);
      create table public.events(id uuid default gen_random_uuid() primary key,venue_id uuid,address text,city text,state text,latitude numeric(10,8),longitude numeric(11,8),city_id uuid,country_id uuid,duplicate_of_id uuid,safety_gated boolean,postal_code text,gated_location_private boolean);
      -- Two-fixture region resolver stand-in; original haversine math.
      create function public.resolve_region_code(k text,n text) returns text language sql immutable as $fn$select case when k='AU' and n='Victoria' then 'AU-VIC' when k='DE' and n='North Rhine-Westphalia' then 'DE-NW' else null end$fn$;
      create function public.haversine_m(lat1 numeric,lng1 numeric,lat2 numeric,lng2 numeric)
      returns double precision language sql immutable parallel safe as $fn$
        select case when lat1 is null or lat2 is null or lng1 is null or lng2 is null then null
        else 2 * 6371000 * asin(sqrt(power(sin(radians((lat2-lat1)::double precision/2)),2)
          + cos(radians(lat1::double precision))*cos(radians(lat2::double precision))
          * power(sin(radians((lng2-lng1)::double precision/2)),2))) end
      $fn$;
      insert into public.countries values
      ('10000000-0000-4000-8000-000000000001','Synthetic AU','AU',-25.2744,133.7751),
      ('10000000-0000-4000-8000-000000000002','Synthetic DE','DE',51.1657,10.4515);
      insert into public.cities values
      ('20000000-0000-4000-8000-000000000001','Eltham','10000000-0000-4000-8000-000000000001','Victoria',-37.7,145.1,null,'real','AU-VIC'),
      ('20000000-0000-4000-8000-000000000002','Recklinghausen','10000000-0000-4000-8000-000000000002','North Rhine-Westphalia',51.6,7.2,null,'real','DE-NW');
    `);
    await db.exec('begin;\n' + migration('20261230162802_reject_country_event_pins') + '\ncommit;');
    await db.exec(read('supabase/tests/reject_country_event_pins.sql'));
    expect((await db.query('select count(*)::int as count from public.events')).rows).toEqual([
      { count: 0 },
    ]);
  });
}, 60_000);

it('runs the original rejected venue pin test only in a disposable synthetic database', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.venues(id uuid primary key,name text,address text,city_id uuid,country_id uuid,state text,postal_code text,latitude numeric(10,8),longitude numeric(11,8),duplicate_of_id uuid,safety_gated boolean,gated_location_private boolean,geocode_attempted boolean);
      create table public.review_queue(id uuid default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,status text,resolved_at timestamptz,details jsonb);
      grant usage on schema public,api_private to service_role;
      grant select,update on public.venues to service_role;
      grant select on public.review_queue to service_role;
      insert into public.venues values('10000000-0000-4000-8000-000000000001','Synthetic Venue','Synthetic street','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Synthetic region','9999',null,null,null,false,false,false);
    `);
    await db.exec('begin;\n' + migration('20261230163512_prevent_repeated_bad_pins') + '\ncommit;');
    // The exact original SQL inserts a review receipt. Keep its bytes in a
    // fixture, never an ambient database test; all rows here are synthetic.
    await db.exec(read('src/lib/__tests__/fixtures/prevent_repeated_bad_pins.sql'));
    expect((await db.query('select count(*)::int as count from public.review_queue')).rows).toEqual(
      [{ count: 0 }],
    );
    await db.exec(`
      insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
      select 'venue',v.id,'city_link_corrected','resolved',now(),jsonb_build_object('rejected_pin',
        md5(jsonb_build_array(v.name,v.address,v.city_id,v.country_id,v.state,v.postal_code,35::float8,-100::float8)::text))
      from public.venues v;
      set role service_role;
    `);
    expect(
      (
        await db.query(
          'update public.venues set latitude=35,longitude=-100 returning latitude,longitude,geocode_attempted',
        )
      ).rows,
    ).toEqual([{ latitude: null, longitude: null, geocode_attempted: true }]);
    await db.exec('reset role');
  });
}, 60_000);
