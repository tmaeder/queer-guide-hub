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
    await db.exec(migration('20261230165920_guard_repeated_pins_missing_postcode'));
    await db.exec(`
      update public.venues set postal_code=null;
      update public.review_queue set details=jsonb_build_object(
        'previous_latitude',35,'previous_longitude',-100,'rejected_pin',
        md5(jsonb_build_array(v.name,v.address,v.city_id,v.country_id,v.state,v.postal_code,35::float8,-100::float8)::text))
      from public.venues v where entity_id=v.id;
    `);
    await db.exec(read('src/lib/__tests__/fixtures/guard_repeated_pins_missing_postcode.sql'));
    await db.exec(migration('20261230171518_preserve_corrected_venue_points'));
    await db.exec(read('src/lib/__tests__/fixtures/preserve_corrected_venue_points.sql'));
    expect(
      (
        await db.query(
          `select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition from pg_proc where oid=to_regprocedure('api_private.prevent_repeated_bad_pin()')`,
        )
      ).rows,
    ).toEqual([
      { body: 'b7b0d13eeaaba7501d73f90ff29ce0a5', definition: '865c8564e21f1498ea1a638b05e6fe98' },
    ]);
    await db.exec(migration('20261230182132_prevent_rounded_bad_pin_reimport'));
    await db.exec(read('src/lib/__tests__/fixtures/prevent_rounded_bad_pin_reimport.sql'));
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
      has_function_privilege('anon',oid,'EXECUTE') as anon_execute,has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,has_function_privilege('service_role',oid,'EXECUTE') as service_execute
      from pg_proc where oid=to_regprocedure('api_private.prevent_repeated_bad_pin()')`)
      ).rows,
    ).toEqual([
      {
        body: 'd4c3b91f548cdfff94c933baa6664592',
        definition: 'c239a7981c8d3c499c4e38f35abaa4b0',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(
          `select md5(pg_get_triggerdef(oid)) as digest from pg_trigger where tgrelid='public.venues'::regclass and tgname='a00_block_repeated_bad_pin'`,
        )
      ).rows,
    ).toEqual([{ digest: '29bfe104bb1466057d17cd360b15ae63' }]);
  });
}, 60_000);

it('retains the original conflicting-city-center guard regression with synthetic city candidates', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.cities(id uuid primary key,name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,field_provenance jsonb);
      -- Identity fallback sufficient for the two synthetic US state codes.
      create function public.geo_subdivision_root(code text) returns text language sql immutable as $fn$select null::text$fn$;
      create function public.haversine_m(lat1 numeric,lng1 numeric,lat2 numeric,lng2 numeric)
      returns double precision language sql immutable parallel safe as $fn$
        select case when lat1 is null or lat2 is null or lng1 is null or lng2 is null then null
        else 2 * 6371000 * asin(sqrt(power(sin(radians((lat2-lat1)::double precision/2)),2)
          + cos(radians(lat1::double precision))*cos(radians(lat2::double precision))
          * power(sin(radians((lng2-lng1)::double precision/2)),2))) end
      $fn$;
      insert into public.cities values
      ('10000000-0000-4000-8000-000000000001','Burlington','US-VT',44.4,-73.2,null,'{}'),
      ('10000000-0000-4000-8000-000000000002','Synthetic reference','US-VT',44.5,-73.2,null,'{"city_place_audit":{"status":"reference_only"}}');
    `);
    // Reconstruct the exact predecessor function from its existing repo source,
    // not its broader migration (which contains unrelated production writers).
    const predecessor = migration('99991791810004_entity_location_country_consistency');
    const start = predecessor.indexOf('CREATE OR REPLACE FUNCTION public.city_region_pick(');
    const end = predecessor.indexOf('$function$;', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    await db.exec(predecessor.slice(start, end + '$function$;'.length));
    await db.exec(`revoke all on function public.city_region_pick(uuid[],text,numeric,numeric,boolean) from public,anon,authenticated;
      grant execute on function public.city_region_pick(uuid[],text,numeric,numeric,boolean) to service_role;`);
    // Apply only the preceding exact region-picker patch subsection. Its
    // spaced match anchors protect four later branches, not the first
    // coordinate branch. Never run the rest of this historic writer/cron file.
    const integrity = migration('99991798480977_city_link_integrity');
    const patchStart = integrity.indexOf(
      'do $patch$\ndeclare\n  d text; before_text text; after_text text;',
    );
    const patchEnd = integrity.indexOf('  execute d;', patchStart);
    expect(patchStart).toBeGreaterThan(-1);
    expect(patchEnd).toBeGreaterThan(patchStart);
    await db.exec(
      integrity.slice(patchStart, patchEnd + '  execute d;'.length) + '\nend\n$patch$;',
    );
    await db.exec(migration('20261230164842_guard_conflicting_city_centers'));
    expect(
      (
        await db.query(`
      select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
        has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
        has_function_privilege('service_role',oid,'EXECUTE') as service_execute
      from pg_proc where oid=to_regprocedure('public.city_region_pick(uuid[],text,numeric,numeric,boolean)')
    `)
      ).rows,
    ).toEqual([
      {
        body: 'a0e0a214998a4cceeb964a37918c310f',
        definition: '1b386c8a8309636950070af57a0369c8',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: true,
      },
    ]);
    await db.exec(read('supabase/tests/guard_conflicting_city_centers.sql'));
  });
}, 60_000);

it('retains the original reviewed event and organization location replay tests only on synthetic data', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.events(id uuid primary key,title text,address text,city_id uuid,country_id uuid,state text,postal_code text,venue_id uuid,start_date timestamptz,latitude numeric(10,8),longitude numeric(11,8),duplicate_of_id uuid,safety_gated boolean,gated_location_private boolean);
      create table public.organizations(id uuid primary key,name text,address text,city_id uuid,country_id uuid,state text,postal_code text,primary_venue_id uuid,latitude numeric(10,8),longitude numeric(11,8),duplicate_of_id uuid,safety_gated boolean,gated_location_private boolean);
      create table public.review_queue(id uuid default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,status text,details jsonb);
      grant usage on schema public,api_private to service_role;
      grant select,update on public.events,public.organizations to service_role;
      grant select on public.review_queue to service_role;
      insert into public.events values('10000000-0000-4000-8000-000000000001','Synthetic Event','Synthetic address','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Synthetic region',null,null,'2027-02-01T18:00:00Z',null,null,null,false,false);
      insert into public.organizations values('10000000-0000-4000-8000-000000000002','Synthetic Organization','Synthetic address','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Synthetic region',null,null,null,null,null,false,false);
      insert into public.review_queue(entity_type,entity_id,review_type,status,details)
      select 'event',v.id,'city_link_corrected','resolved',jsonb_build_object('previous_latitude',35,'previous_longitude',-100,'rejected_location_v1',
        jsonb_build_array(v.title,v.address,v.city_id,v.country_id,v.state,v.postal_code,v.venue_id,extract(epoch from v.start_date),35::float8,-100::float8)) from public.events v
      union all
      select 'organization',v.id,'city_link_corrected','resolved',jsonb_build_object('previous_latitude',35,'previous_longitude',-100,'rejected_location_v1',
        jsonb_build_array(v.name,v.address,v.city_id,v.country_id,v.state,v.postal_code,v.primary_venue_id,null::numeric,35::float8,-100::float8)) from public.organizations v;
    `);
    await db.exec(migration('20261230173647_protect_reviewed_event_and_organization_locations'));
    // Original test reads an ambient fixture; its exact bytes stay isolated to this in-memory database.
    await db.exec(
      read('src/lib/__tests__/fixtures/protect_reviewed_event_and_organization_locations.sql'),
    );
    expect(
      (
        await db.query(
          `select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition from pg_proc where oid=to_regprocedure('api_private.keep_reviewed_location()')`,
        )
      ).rows,
    ).toEqual([
      { body: '407804a3febe9b72bff9dc9c5f4d2280', definition: '8056455f4bc15fbd5ff91a5412a13d31' },
    ]);
    expect(
      (
        await db.query(
          `select tgrelid::regclass::text as relation,md5(pg_get_triggerdef(oid)) as digest from pg_trigger where tgname='a00_keep_reviewed_location' order by 1`,
        )
      ).rows,
    ).toEqual([
      { relation: 'events', digest: 'bd94004773612365d793b4e066fe0582' },
      { relation: 'organizations', digest: 'ac7673b75252afcf71939aeb06ce4f32' },
    ]);
    await db.exec(migration('20261231091650_guard_rounded_reviewed_locations'));
    const replay = read(
      'src/lib/__tests__/fixtures/protect_reviewed_event_and_organization_locations.sql',
    );
    await db.exec(replay);
    await db.exec(
      replay
        .replaceAll('set latitude=y,longitude=x;', 'set latitude=y+0.000001,longitude=x-0.000001;')
        .replaceAll('abs(latitude-y)>0.000001', 'abs(latitude-y-0.000001)>0.0000001'),
    );
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
        from pg_proc where oid=to_regprocedure('api_private.keep_reviewed_location()')`)
      ).rows,
    ).toEqual([
      {
        body: 'dc32f1f48669541b17bd6d40937aaf88',
        definition: 'b8016b7aee7b14ebaccc9b8cba37da9e',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgrelid::regclass::text as relation,md5(pg_get_triggerdef(oid)) as digest,tgenabled
          from pg_trigger where tgname='a00_keep_reviewed_location' order by 1`)
      ).rows,
    ).toEqual([
      { relation: 'events', digest: 'bd94004773612365d793b4e066fe0582', tgenabled: 'O' },
      { relation: 'organizations', digest: 'ac7673b75252afcf71939aeb06ce4f32', tgenabled: 'O' },
    ]);
    await db.exec(`
      alter table events add data_source text, add external_id text, add city text, add city_raw text,
        add city_place_id bigint, add venue_name text, add description text, add organizer_id uuid, add status text;
    `);
    await db.exec(migration('20270101154915_guard_reviewed_event_pin_context'));
    await db.exec(replay);
    await db.exec(`
      update review_queue set review_type='city_link_conflict',
        details=details||jsonb_build_object('reviewed_event_context',
          md5(jsonb_build_array(null,null,null,null,null,null,null,null,null)::text))
        where entity_type='event';
      set role service_role;
      update events set latitude=35.000001,longitude=-100;
    `);
    const pin = 'select latitude::float8 as lat from events';
    expect((await db.query(pin)).rows).toEqual([{ lat: null }]);
    await db.exec("update events set description='Confirmed venue',latitude=35,longitude=-100");
    expect((await db.query(pin)).rows).toEqual([{ lat: 35 }]);
    await db.exec(
      'update events set description=null,latitude=null,longitude=null;update events set latitude=36,longitude=-100',
    );
    expect((await db.query(pin)).rows).toEqual([{ lat: 36 }]);
    await db.exec('reset role');
  });
}, 60_000);

it('runs the exact capital-region rule against synthetic contradictory source receipts', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.countries(id uuid primary key,code text);
      create table public.cities(id uuid primary key,country_id uuid,name text,region_code text,region_name text,duplicate_of_id uuid,shell_status text,field_provenance jsonb);
      create table public.events(venue_id uuid);
      create table public.organizations(primary_venue_id uuid);
      insert into public.countries values('10000000-0000-4000-8000-000000000001','AR');
      insert into public.cities values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Buenos Aires','AR-C','Autonomous City of Buenos Aires',null,'real','{}');
      -- Minimal independent resolver anchor fixture: never invoke the broader production resolver.
      create function api_private.reconcile_city_links() returns void language plpgsql as $fn$
      declare dummy integer;
      begin
  with state_receipts as materialized (select 1)
        select 1 into strict dummy from state_receipts;
        update pg_temp.synthetic_city_final set city=case when f.proof is not null then f.city else 'unchanged' end from pg_temp.synthetic_city_final f;
      end
      $fn$;
    `);
    await db.exec(migration('20261230175226_normalize_verified_buenos_aires_region'));
    expect(
      (
        await db.query(
          `select position('city=case when f.proof is not null and f.candidate is not null then' in prosrc)>0 as guard from pg_proc where oid=to_regprocedure('api_private.reconcile_city_links()')`,
        )
      ).rows,
    ).toEqual([{ guard: true }]);
    await db.exec(read('src/lib/__tests__/fixtures/normalize_verified_buenos_aires_region.sql'));
  });
}, 60_000);

it('runs the exact opted-in distance postal context regression on synthetic records', async () => {
  await withSyntheticDb(async (db) => {
    await db.exec(`
      create table public.venues(id uuid primary key,name text,address text,postal_code text,website text,safety_gated boolean,gated_location_private boolean,duplicate_of_id uuid);
      create table public.events(id uuid primary key,title text,address text,postal_code text,website text,safety_gated boolean,gated_location_private boolean,duplicate_of_id uuid,venue_id uuid,start_date timestamptz);
      -- Independent resolver anchor; no real scan or worker invocation.
      create function api_private.reconcile_city_links() returns void language plpgsql as $fn$
      begin
        perform 1 from pg_temp.synthetic_scan s where exists (select from pg_temp.synthetic_review q where q.entity_id=s.entity and not q.details ? 'auto_closed');
      end $fn$;
    `);
    await db.exec(migration('20261230180510_recheck_confirmed_distance_on_postal_changes'));
    await db.exec(
      read('src/lib/__tests__/fixtures/recheck_confirmed_distance_on_postal_changes.sql'),
    );
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
      has_function_privilege('anon',oid,'EXECUTE') as anon_execute,has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,has_function_privilege('service_role',oid,'EXECUTE') as service_execute
      from pg_proc where oid=to_regprocedure('api_private.distance_postal_context(text,uuid)')`)
      ).rows,
    ).toEqual([
      {
        body: 'e670ae335631e578568169fdbf9eb401',
        definition: '950f8ae4904e9f29a2979e7293a949b5',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(
          `select position('or q.details->>''postal_context_v1''=api_private.distance_postal_context(s.kind,s.entity)' in prosrc)>0 as guard from pg_proc where oid=to_regprocedure('api_private.reconcile_city_links()')`,
        )
      ).rows,
    ).toEqual([{ guard: true }]);
    await db.exec('alter table venues add country text');
    await db.exec(migration('20270102072325_keep_verified_embedded_us_zip'));
    await db.exec(`
      insert into venues(id,name,address,country,safety_gated,gated_location_private)
      values(gen_random_uuid(),'Inn','123 Road, Town, AK 99712, USA','US',false,false);
    `);
    const context = async () =>
      (
        await db.query<{ key: string }>(
          "select api_private.distance_postal_context('venue',id) as key from venues",
        )
      ).rows[0].key;
    const before = await context();
    expect(before).toBeTruthy();
    await db.exec("update venues set postal_code='99712'");
    expect(await context()).toBe(before);
    await db.exec("update venues set postal_code='99713'");
    expect(await context()).not.toBe(before);
    await db.exec("update venues set postal_code='99712',country='CA'");
    expect(await context()).not.toBe(before);
    await db.exec("update venues set country='US',address='124 Road, Town, AK 99712, USA'");
    expect(await context()).not.toBe(before);
    await db.exec('update venues set safety_gated=true');
    expect(await context()).toBeNull();
  });
}, 60_000);

it('retains exact reviewed municipal boundary decisions and no client privilege in isolation', async () => {
  await withSyntheticDb(async (db) => {
    // Only the predecessor pure helper/ACL, never the surrounding reconciliation patch.
    const predecessor = migration('20261230134139_verified_city_boundaries');
    const start = predecessor.indexOf('create function api_private.verified_city_boundary(');
    const end = predecessor.indexOf(
      'revoke all on function api_private.verified_city_boundary(text,text) from public,anon,authenticated;',
      start,
    );
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    await db.exec(
      predecessor.slice(
        start,
        end +
          'revoke all on function api_private.verified_city_boundary(text,text) from public,anon,authenticated;'
            .length,
      ),
    );
    await db.exec(migration('20261230183614_extend_verified_city_boundary_receipts'));
    await db.exec(read('src/lib/__tests__/fixtures/verified_city_boundary_receipts.sql'));
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
      has_function_privilege('anon',oid,'EXECUTE') as anon_execute,has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,has_function_privilege('service_role',oid,'EXECUTE') as service_execute
      from pg_proc where oid=to_regprocedure('api_private.verified_city_boundary(text,text)')`)
      ).rows,
    ).toEqual([
      {
        body: '35fc3b0cfd05a9f04b7cd7e0561904e3',
        definition: 'd32c6ecfbcb080c8c246d51f884f3ced',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
  });
}, 60_000);
