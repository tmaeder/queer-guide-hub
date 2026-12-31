import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const migration = (name: string) => read('supabase/migrations/' + name + '.sql');
const fixture = (name: string) => read('src/lib/__tests__/fixtures/' + name + '.sql');

it('retains the sixteen already-applied legacy-region regressions in a disposable database only', async () => {
  // No URL, credentials, external network, cron, or actual directory data.
  // The original tests redirect helper definitions to their own synthetic temporary tables.
  const db = new PGlite({ extensions: { unaccent } });
  try {
    await db.exec(`
      create schema api_private;
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.venues(id uuid primary key,name text,city_id uuid,country_id uuid,city text,state text,data_source text,external_id text,safety_gated boolean,gated_location_private boolean,duplicate_of_id uuid,city_raw text,address text,postal_code text,city_place_id uuid,latitude numeric,longitude numeric);
      create table public.cities(id uuid primary key,country_id uuid,name text,latitude numeric,longitude numeric,region_code text,region_name text,shell_status text,duplicate_of_id uuid);
      create table public.countries(id uuid primary key,code text);
      create table public.geo_subdivisions(code text,country_code text,name text);
      create table public.venue_sources(id uuid primary key,venue_id uuid,source_slug text,is_primary boolean,payload_hash text);
      create table public.review_queue(entity_type text,entity_id uuid,review_type text,status text,details jsonb);
    `);
    expect(
      (
        await db.query(
          "select count(*)::int as count from pg_extension where extname in ('pg_cron','pg_net')",
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    const predecessor = migration('20261230134139_verified_city_boundaries');
    const start = predecessor.indexOf('create function api_private.verified_city_boundary(');
    const acl =
      'revoke all on function api_private.verified_city_boundary(text,text) from public,anon,authenticated;';
    const end = predecessor.indexOf(acl, start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    await db.exec(predecessor.slice(start, end + acl.length));
    await db.exec(migration('20261230183614_extend_verified_city_boundary_receipts'));
    await db.exec(migration('20261230185130_normalize_verified_legacy_region_imports'));
    await db.exec(fixture('normalize_verified_legacy_region_imports'));
    await db.exec(migration('20261230190425_keep_state_matched_city_on_reimport'));
    await db.exec(fixture('keep_state_matched_city_on_reimport'));
    await db.exec(migration('20261230192036_keep_verified_region_on_identical_reimport'));
    await db.exec(fixture('keep_verified_region_on_identical_reimport'));
    expect(
      (
        await db.query(`
      select proname as name,md5(prosrc) as body,md5(pg_get_functiondef(p.oid)) as definition,prosecdef,
        has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
        has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='api_private'
        and proname in ('normalize_legacy_region','keep_state_matched_city','keep_verified_import_region','verified_city_boundary') order by proname
    `)
      ).rows,
    ).toEqual([
      {
        name: 'keep_state_matched_city',
        body: 'b04425d98a574932f504437ec7da1999',
        definition: '583a23e1bb7e38d6af2a37f083eaf1cf',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'keep_verified_import_region',
        body: '0520259235cb62b10bf016e4da07fa66',
        definition: '2aa24239f08c153fbef6cfc8337c748f',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'normalize_legacy_region',
        body: 'b71a759746902f3e78546e7fa256cfc8',
        definition: 'c29ea9a5b0741ce705cb1eae8facfc95',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'verified_city_boundary',
        body: '3e8c7ba4d86d16330b37b1c9df71c6e7',
        definition: 'da96c8f2cdf9c7df8da6cf0b5c1c1fc7',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    // Installed trigger metadata matches the recorded history; this test does not invoke those live paths.
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
      from pg_trigger where tgrelid='public.venues'::regclass and not tgisinternal order by tgname`)
      ).rows,
    ).toEqual([
      {
        tgname: 'a0_keep_state_matched_city',
        tgenabled: 'O',
        tgtype: 19,
        digest: '95766d24e9c162522fa4be58fb73f4e5',
      },
      {
        tgname: 'a0_keep_verified_import_region',
        tgenabled: 'O',
        tgtype: 19,
        digest: '6bb5d58ae09f2d1753afd4bfaf0b2b4b',
      },
      {
        tgname: 'normalize_legacy_region',
        tgenabled: 'O',
        tgtype: 23,
        digest: '0a8409d486184efb80a5a7259416c253',
      },
    ]);
    // Check the fourth original only after all three intermediate historical assertions above.
    await db.exec(migration('20261230201153_verify_municipal_boundaries_and_district_receipts'));
    await db.exec(fixture('verify_municipal_boundaries_and_district_receipts'));
    expect(
      (
        await db.query(`
      select proname as name,md5(prosrc) as body,md5(pg_get_functiondef(p.oid)) as definition,prosecdef,
        has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
        has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='api_private'
        and proname in ('normalize_legacy_region','keep_state_matched_city','keep_verified_import_region','verified_city_boundary') order by proname
    `)
      ).rows,
    ).toEqual([
      {
        name: 'keep_state_matched_city',
        body: 'b04425d98a574932f504437ec7da1999',
        definition: '583a23e1bb7e38d6af2a37f083eaf1cf',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'keep_verified_import_region',
        body: '2a97de5ff129c81aafac25e78434ba5e',
        definition: '608e129f651286298a8bc82b4b0944ea',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'normalize_legacy_region',
        body: 'b71a759746902f3e78546e7fa256cfc8',
        definition: 'c29ea9a5b0741ce705cb1eae8facfc95',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
      {
        name: 'verified_city_boundary',
        body: 'ce8682e53f902f211f93670a731c5cda',
        definition: '7e1a3142dad325954fe15e50f522d65b',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    // Installed trigger metadata matches the recorded history; this test does not invoke those live paths.
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
      from pg_trigger where tgrelid='public.venues'::regclass and not tgisinternal order by tgname`)
      ).rows,
    ).toEqual([
      {
        tgname: 'a0_keep_state_matched_city',
        tgenabled: 'O',
        tgtype: 19,
        digest: '95766d24e9c162522fa4be58fb73f4e5',
      },
      {
        tgname: 'a0_keep_verified_import_region',
        tgenabled: 'O',
        tgtype: 19,
        digest: '6bb5d58ae09f2d1753afd4bfaf0b2b4b',
      },
      {
        tgname: 'normalize_legacy_region',
        tgenabled: 'O',
        tgtype: 23,
        digest: '0a8409d486184efb80a5a7259416c253',
      },
    ]);
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Replay the fifth historical patch only after all fourth-stage proofs.
    await db.exec(migration('20261231080712_keep_verified_administrative_regions'));
    const replay = fixture('keep_verified_region_on_identical_reimport');
    for (const rule of ['district_igac_287', 'verified_district_267', 'verified_admin_263']) {
      await db.exec(replay.replace('district_igac_287', rule));
    }
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Replay the sixth historical patch after the fifth-stage checks.
    await db.exec(migration('20261231081606_keep_corroborated_region'));
    for (const rule of [
      'district_igac_287',
      'verified_district_267',
      'verified_admin_263',
      'verified_region_238',
    ]) {
      await db.exec(replay.replace('district_igac_287', rule));
    }
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Seventh historical geography-only repair, after all six previous assertions.
    // Load only the exact established public resolver definitions, not the seed/backfills.
    const cityKeySource = migration('20261001110000_capital_scope_columns');
    const cityKeyStart = cityKeySource.indexOf('CREATE OR REPLACE FUNCTION public.city_name_key');
    const cityKeyEnd = cityKeySource.indexOf(
      'COMMENT ON FUNCTION public.city_name_key',
      cityKeyStart,
    );
    expect(cityKeyStart).toBeGreaterThan(-1);
    expect(cityKeyEnd).toBeGreaterThan(cityKeyStart);
    const resolverSource = migration('99991790994947_geo_subdivisions_region_code');
    const resolverStart = resolverSource.indexOf(
      'create or replace function public.geo_subdivision_norm',
    );
    const resolverEnd = resolverSource.indexOf(
      'grant execute on function public.resolve_region_code',
      resolverStart,
    );
    expect(resolverStart).toBeGreaterThan(-1);
    expect(resolverEnd).toBeGreaterThan(resolverStart);
    await db.exec(`
      create schema extensions;
      create extension unaccent with schema extensions;
      alter table public.geo_subdivisions add primary key(code),add column subdivision_type text,add column parent_code text,add column fips_code text,add column wikidata_qid text,add column latitude numeric,add column longitude numeric,add column aliases text[] not null default '{}',add column name_keys text[] not null default '{}',add column core_keys text[] not null default '{}';
      create table public.country_subdivisions(country_id uuid,code text,name text,type text,source text,primary key(country_id,code));
      alter table public.cities add column updated_at timestamptz;
      insert into public.countries values('00000000-0000-0000-0000-000000000001','BM');
      insert into public.geo_subdivisions(code,country_code,name,subdivision_type,fips_code,wikidata_qid,aliases,name_keys,core_keys)
        values('BM-HA','BM','Hamilton','parish','02','Q289876',array['Hamilton'],array['hamilton'],array['hamilton']);
      insert into public.country_subdivisions values('00000000-0000-0000-0000-000000000001','BM-HA','Hamilton','parish','fixture');
      insert into public.cities(id,country_id,name,latitude,longitude,region_code,region_name,shell_status)
        values('32e64568-4c5a-43e3-bb50-2ee7bcd27f7e','00000000-0000-0000-0000-000000000001','City of Hamilton',32.2944433,-64.7833228,'BM-HA','Hamilton','real'),
          ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Hamilton Parish',32.2944433,-64.7833228,'BM-HA','Hamilton','real');
    `);
    await db.exec(cityKeySource.slice(cityKeyStart, cityKeyEnd));
    await db.exec(resolverSource.slice(resolverStart, resolverEnd));
    expect(
      (
        await db.query(
          `select proname,md5(pg_get_functiondef(p.oid)) digest from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in ('city_name_key','geo_subdivision_norm','geo_subdivision_core','geo_subdivision_root','resolve_region_code') order by proname`,
        )
      ).rows,
    ).toEqual([
      { proname: 'city_name_key', digest: 'ebd3b833f0bfbf4ecf244e1b1a597088' },
      { proname: 'geo_subdivision_core', digest: '40294285132aacd1a4a62b26567df2c6' },
      { proname: 'geo_subdivision_norm', digest: '43f17cbd7f645fd773a3f4bb45ad89bc' },
      { proname: 'geo_subdivision_root', digest: '14f69c0e6bba50ff9422ad52c8721619' },
      { proname: 'resolve_region_code', digest: '6f9e29a88f7cb344f66d562722d8bb1f' },
    ]);
    expect(
      (await db.query("select public.resolve_region_code('BM','Hamilton') as code")).rows,
    ).toEqual([{ code: 'BM-HA' }]);
    await db.exec(migration('20261231082942_distinguish_hamilton_city_and_parish'));
    await db.exec(fixture('hamilton_municipality'));
    expect(
      (await db.query('select name,region_code from public.cities order by name')).rows,
    ).toEqual([
      { name: 'City of Hamilton', region_code: 'BM-HC' },
      { name: 'Hamilton Parish', region_code: 'BM-HA' },
    ]);
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Eighth original: retain the earlier fixture as-is before this later patch.
    await db.exec(migration('20261231084430_protect_verified_region_and_namesake_centres'));
    for (const rule of [
      'district_igac_287',
      'verified_district_267',
      'verified_admin_263',
      'verified_region_238',
      'verified_region_228',
    ]) {
      await db.exec(replay.replace('district_igac_287', rule));
    }
    await db.exec(fixture('protect_verified_region_and_namesake_centres'));
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Ninth original: exact full-source receipt protection in disposable fixtures only.
    await db.exec(migration('20261231085332_keep_verified_location_replays'));
    await db.exec(fixture('verified_location_replay'));
    const replayAcl = (
      await db.query(`
      select p.prosecdef, has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
        has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute,
        md5(pg_get_functiondef(p.oid)) as definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='api_private' and proname='keep_verified_location_replay'
    `)
    ).rows;
    const replayTrigger = (
      await db.query(`
      select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
      from pg_trigger where tgrelid='public.venues'::regclass
        and tgname='a0_keep_verified_location_replay'
    `)
    ).rows;
    expect(replayAcl).toEqual([
      {
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
        definition: 'b52c35a75ce4ecba972121013630d032',
      },
    ]);
    expect(replayTrigger).toEqual([
      {
        tgname: 'a0_keep_verified_location_replay',
        tgenabled: 'O',
        tgtype: 19,
        digest: '7df4a55eadeacce6bf06dc5c27d98819',
      },
    ]);
    expect((await db.query('select count(*)::int as count from public.venues')).rows).toEqual([
      { count: 0 },
    ]);
    // Tenth historical patch: exact existing public gate helpers, synthetic rows only.
    const orgSource = migration('99991792753155_org_safety_gate_follows_venue_merge');
    const orgStart = orgSource.indexOf('create or replace function public.set_org_safety_gated()');
    const orgEnd = orgSource.indexOf('end $fn$;', orgStart);
    expect(orgStart).toBeGreaterThan(-1);
    expect(orgEnd).toBeGreaterThan(orgStart);
    const riskSource = migration('20260904203201_death_penalty_risk_three_states_in_sql');
    const deathStart = riskSource.indexOf('CREATE OR REPLACE FUNCTION public.death_penalty_risk');
    const deathEnd = riskSource.indexOf('$function$;', deathStart);
    const riskStart = riskSource.indexOf('CREATE OR REPLACE FUNCTION public.location_is_high_risk');
    const riskEnd = riskSource.indexOf('$function$;', riskStart);
    expect(deathStart).toBeGreaterThan(-1);
    expect(deathEnd).toBeGreaterThan(deathStart);
    expect(riskStart).toBeGreaterThan(deathEnd);
    expect(riskEnd).toBeGreaterThan(riskStart);
    const triggerSource = migration('99991792403561_org_inherits_venue_safety_gate');
    const oldTriggerStart = triggerSource.indexOf('create trigger trg_organizations_safety_gated');
    const oldTriggerEnd = triggerSource.indexOf(
      'execute function public.set_org_safety_gated();',
      oldTriggerStart,
    );
    expect(oldTriggerStart).toBeGreaterThan(-1);
    expect(oldTriggerEnd).toBeGreaterThan(oldTriggerStart);
    await db.exec(`
      create table public.geo_places(id uuid primary key,country_id uuid,place_type text);
      create table public.geo_country_profiles(place_id uuid primary key,lgbti_criminalization jsonb);
      create table public.organizations(id uuid primary key,country_id uuid,city_id uuid,primary_venue_id uuid,safety_gated boolean,state text);
    `);
    await db.exec(riskSource.slice(deathStart, deathEnd + '$function$;'.length));
    await db.exec(riskSource.slice(riskStart, riskEnd + '$function$;'.length));
    await db.exec(orgSource.slice(orgStart, orgEnd + 'end $fn$;'.length));
    expect(
      (
        await db.query(`select proname,md5(pg_get_functiondef(p.oid)) digest
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and proname in ('location_is_high_risk','set_org_safety_gated')
      order by proname`)
      ).rows,
    ).toEqual([
      { proname: 'location_is_high_risk', digest: '31beabf41e65d624f5f503d32c91f022' },
      { proname: 'set_org_safety_gated', digest: '068150a8cf38c76a429fd2ffa5e63588' },
    ]);
    // Model only the preceding state-only country-risk recomputation, not the whole geo pipeline.
    await db.exec(`
      create function public.synthetic_country_recheck() returns trigger language plpgsql as $fixture$
      begin new.safety_gated := public.location_is_high_risk(new.country_id,new.city_id); return new; end $fixture$;
      create trigger a_synthetic_country_recheck before update of state on public.organizations
        for each row execute function public.synthetic_country_recheck();
      insert into public.geo_country_profiles values
        ('00000000-0000-0000-0000-000000000010','{"legal":"true"}'),
        ('00000000-0000-0000-0000-000000000011','{"legal":"false"}');
      insert into public.venues(id,safety_gated,duplicate_of_id) values
        ('00000000-0000-0000-0000-000000000020',true,null),
        ('00000000-0000-0000-0000-000000000021',false,'00000000-0000-0000-0000-000000000020'),
        ('00000000-0000-0000-0000-000000000022',false,null);
    `);
    await db.exec(
      triggerSource.slice(
        oldTriggerStart,
        oldTriggerEnd + 'execute function public.set_org_safety_gated();'.length,
      ),
    );
    await db.exec(`
      insert into public.organizations values
        ('00000000-0000-0000-0000-000000000030','00000000-0000-0000-0000-000000000010',null,'00000000-0000-0000-0000-000000000020',false,'Before'),
        ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000010',null,'00000000-0000-0000-0000-000000000021',false,'Before'),
        ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000010',null,'00000000-0000-0000-0000-000000000022',false,'Before'),
        ('00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011',null,null,false,'Before');
    `);
    const gates = async () =>
      (await db.query('select safety_gated as gate from public.organizations order by id')).rows;
    expect(await gates()).toEqual([
      { gate: true },
      { gate: true },
      { gate: false },
      { gate: true },
    ]);
    await db.exec("update public.organizations set state='Old trigger state edit'");
    expect(await gates()).toEqual([
      { gate: false },
      { gate: false },
      { gate: false },
      { gate: true },
    ]);
    await db.exec(migration('20261231085543_retain_venue_protection_on_organization_state_edits'));
    await db.exec(fixture('organization_state_protection'));
    await db.exec("update public.organizations set state='New trigger state edit'");
    expect(await gates()).toEqual([
      { gate: true },
      { gate: true },
      { gate: false },
      { gate: true },
    ]);
    // Eleventh original: install the exact resolver definition but never invoke
    // its complete pipeline. The original fixture extracts only its two branches,
    // with a deliberately synthetic no-write resolver probe.
    const havSource = migration('20260414250000_venue_data_ops_foundation');
    const havStart = havSource.indexOf('CREATE OR REPLACE FUNCTION public.haversine_m');
    const havEnd = havSource.indexOf('$$;', havStart);
    expect(havStart).toBeGreaterThan(-1);
    expect(havEnd).toBeGreaterThan(havStart);
    const fillSource = migration('99991797846186_entity_location_fill_text_only');
    const fillStart = fillSource.indexOf('create or replace function public.run_entity_location_fill');
    const fillEnd = fillSource.indexOf('grant execute on function public.run_entity_location_fill(integer) to service_role;', fillStart);
    expect(fillStart).toBeGreaterThan(-1);
    expect(fillEnd).toBeGreaterThan(fillStart);
    await db.exec(havSource.slice(havStart, havEnd + '$$;'.length));
    // Exact existing search_path recorded in pg_get_functiondef; fixture only.
    await db.exec("alter function public.haversine_m(numeric,numeric,numeric,numeric) set search_path to 'public','pg_catalog'");
    await db.exec(fillSource.slice(fillStart,fillEnd + 'grant execute on function public.run_entity_location_fill(integer) to service_role;'.length));
    await db.exec(`
      alter table public.countries add column latitude numeric,add column longitude numeric;
      insert into public.countries(id,code,latitude,longitude)
        values('00000000-0000-0000-0000-000000000041','CL',0,0);
    `);
    await db.exec(migration('20261231090615_match_only_at_country_centres'));
    await db.exec(fixture('location_fill_country_default'));
    expect((await db.query(`
      select proname,md5(pg_get_functiondef(p.oid)) as digest,p.prosecdef,
        has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
        has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and proname in ('haversine_m','run_entity_location_fill') order by proname
    `)).rows).toEqual([
      {proname:'haversine_m',digest:'85b618c9353ce85239de9893d6948e95',prosecdef:false,anon_execute:true,auth_execute:true,service_execute:true},
      {proname:'run_entity_location_fill',digest:'907df6b21c1a44af7269315a0e7d90df',prosecdef:true,anon_execute:false,auth_execute:false,service_execute:true},
    ]);
    // Thirteenth documentary original (twelfth overall legacy runner stage;
    // the independent rounded-location postal test retains its own proof).
    await db.exec(migration('20261231094359_keep_verified_municipality_replays'));
    const locationReplay = fixture('verified_location_replay');
    await db.exec(locationReplay);
    const municipality = locationReplay
      .replace('verified_location_221', 'verified_municipality_202')
      .replaceAll("'Wrong'", "'Right'");
    await db.exec(municipality);
    await db.exec(
      municipality
        .replaceAll('30,40', '10,20')
        .replaceAll('latitude=30', 'latitude=10')
        .replaceAll('longitude=40', 'longitude=20'),
    );
    // An exact municipality receipt must not block a changed region or a same-city import.
    const municipalityNegative = (
      source: string,
      cityId: number,
      state: string,
    ) => {
      const boundary = source.indexOf('do $test$');
      expect(boundary).toBeGreaterThan(-1);
      return source.slice(0, boundary) + `
        do $negative$
        begin
          execute replace(replace(pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure),
            'api_private.keep_verified_location_replay','pg_temp.keep_verified_location_replay'),'public.','pg_temp.');
          create trigger replay before update on pg_temp.venues for each row execute function pg_temp.keep_verified_location_replay();
          update pg_temp.venues set city_id=${cityId},city='Other',state='${state}',latitude=30,longitude=40;
          if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(${cityId},'Other','${state}',30,40))
          then raise exception 'Out-of-scope municipality replay blocked'; end if;
        end $negative$;
        rollback;
      `;
    };
    await db.exec(municipalityNegative(
      locationReplay.replace('verified_location_221','verified_municipality_202'),3,'Wrong',
    ));
    await db.exec(municipalityNegative(
      municipality
        .replace("'city' entity_type,3 entity_id","'city' entity_type,1 entity_id")
        .replace("10,20,3,'Other','Right',30,40","10,20,1,'Other','Right',30,40"),1,'Right',
    ));
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
          from pg_proc where oid=to_regprocedure('api_private.keep_verified_location_replay()')`)
      ).rows,
    ).toEqual([
      {
        body: 'c3e6faa9cfe6c53613f5f7a8d4443f18',
        definition: '92276e04835cdcb52e8a385d64689429',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
          from pg_trigger where tgrelid='public.venues'::regclass
          and tgname='a0_keep_verified_location_replay'`)
      ).rows,
    ).toEqual([
      {tgname:'a0_keep_verified_location_replay',tgenabled:'O',tgtype:19,digest:'7df4a55eadeacce6bf06dc5c27d98819'},
    ]);
    // Fourteenth documentary original, after the municipality-only proof.
    await db.exec(migration('20261231095320_keep_verified_city_state_replays'));
    await db.exec(locationReplay);
    const stateReplay = locationReplay.replace(
      'verified_location_221',
      'verified_municipality_202',
    );
    await db.exec(
      stateReplay.replace(
        'do $test$',
        "insert into cities values (3,1,'Other','Wrong','real',null); do $test$",
      ),
    );
    // Even with a matching receipt, the rejected city must still verify the state.
    await db.exec(
      stateReplay
        .replace(
          'do $test$',
          "insert into cities values (3,1,'Other','Different','real',null); do $test$",
        )
        .replace(
          "if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(1,'One','Right',10,20)) then raise exception 'Replay accepted';",
          "if not exists(select from pg_temp.venues where city_id=3) then raise exception 'Unverified state blocked';",
        ),
    );
    await db.exec(municipality);
    await db.exec(
      municipality
        .replaceAll('30,40', '10,20')
        .replaceAll('latitude=30', 'latitude=10')
        .replaceAll('longitude=40', 'longitude=20'),
    );
    await db.exec(municipalityNegative(
      stateReplay,3,'Wrong',
    ));
    await db.exec(municipalityNegative(
      municipality
        .replace("'city' entity_type,3 entity_id","'city' entity_type,1 entity_id")
        .replace("10,20,3,'Other','Right',30,40","10,20,1,'Other','Right',30,40"),1,'Right',
    ));
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
          from pg_proc where oid=to_regprocedure('api_private.keep_verified_location_replay()')`)
      ).rows,
    ).toEqual([
      {
        body: '84bedb3a94d174d3bf12487abb377e4b',
        definition: '5077c7549475aa1b7ddc9c004731b46d',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
          from pg_trigger where tgrelid='public.venues'::regclass
          and tgname='a0_keep_verified_location_replay'`)
      ).rows,
    ).toEqual([
      {tgname:'a0_keep_verified_location_replay',tgenabled:'O',tgtype:19,digest:'7df4a55eadeacce6bf06dc5c27d98819'},
    ]);
    // Fifteenth documentary original, after all reviewed city/state assertions.
    await db.exec(migration('20261231100807_guard_verified_local_city_names'));
    await db.exec(fixture('verified_local_name'));
    await db.exec(locationReplay);
    await db.exec(
      stateReplay.replace(
        'do $test$',
        "insert into cities values (3,1,'Other','Wrong','real',null); do $test$",
      ),
    );
    await db.exec(
      stateReplay
        .replace(
          'do $test$',
          "insert into cities values (3,1,'Other','Different','real',null); do $test$",
        )
        .replace(
          "if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(1,'One','Right',10,20)) then raise exception 'Replay accepted';",
          "if not exists(select from pg_temp.venues where city_id=3) then raise exception 'Unverified state blocked';",
        ),
    );
    await db.exec(municipality);
    await db.exec(
      municipality
        .replaceAll('30,40', '10,20')
        .replaceAll('latitude=30', 'latitude=10')
        .replaceAll('longitude=40', 'longitude=20'),
    );
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
          from pg_proc where oid=to_regprocedure('api_private.keep_verified_location_replay()')`)
      ).rows,
    ).toEqual([
      {
        body: 'c64fc375f1a0bb7936d08661c77da56f',
        definition: '753f25b3991d29b930f87f6598a0e592',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
          from pg_trigger where tgrelid='public.venues'::regclass
          and tgname='a0_keep_verified_location_replay'`)
      ).rows,
    ).toEqual([
      {tgname:'a0_keep_verified_location_replay',tgenabled:'O',tgtype:19,digest:'7601537095698bbf1edb7721c8c7740b'},
    ]);
    // Sixteenth documentary original, preserve group membership and per-venue evidence.
    await db.exec(migration('20261231102937_guard_verified_capital_region_replays'));
    const labelReplay = fixture('verified_local_name');
    await db.exec(labelReplay);
    const splitGroup = labelReplay
      .replace("'venue' entity_type,2 entity_id", "'city' entity_type,3 entity_id")
      .replace(
        "'verified_local_name_199'",
        "'verified_capital_195','member_ids',jsonb_build_array('2')",
      );
    await db.exec(splitGroup);
    await db.exec(
      splitGroup
        .replace("jsonb_build_array('2')", "jsonb_build_array('4')")
        .replace(
          "<>'New' then raise exception 'Stale name restored'",
          "<>'Old' then raise exception 'Nonmember blocked'",
        ),
    );
    await db.exec(locationReplay);
    await db.exec(
      stateReplay.replace(
        'do $test$',
        "insert into cities values (3,1,'Other','Wrong','real',null); do $test$",
      ),
    );
    await db.exec(
      stateReplay
        .replace(
          'do $test$',
          "insert into cities values (3,1,'Other','Different','real',null); do $test$",
        )
        .replace(
          "if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(1,'One','Right',10,20)) then raise exception 'Replay accepted';",
          "if not exists(select from pg_temp.venues where city_id=3) then raise exception 'Unverified state blocked';",
        ),
    );
    await db.exec(municipality);
    await db.exec(
      municipality
        .replaceAll('30,40', '10,20')
        .replaceAll('latitude=30', 'latitude=10')
        .replaceAll('longitude=40', 'longitude=20'),
    );
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
          from pg_proc where oid=to_regprocedure('api_private.keep_verified_location_replay()')`)
      ).rows,
    ).toEqual([
      {
        body: 'f79674f928610b0e68a8c30c29d7337c',
        definition: '65583bd03c9c3e2548ee036e682a6025',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
          from pg_trigger where tgrelid='public.venues'::regclass
          and tgname='a0_keep_verified_location_replay'`)
      ).rows,
    ).toEqual([
      {tgname:'a0_keep_verified_location_replay',tgenabled:'O',tgtype:19,digest:'7601537095698bbf1edb7721c8c7740b'},
    ]);
    // Seventeenth documentary original: labels alone normalize, and only by opt-in.
    await db.exec(migration('20261231104055_normalize_verified_replay_labels'));
    await db.exec(labelReplay);
    const normalizedReplay = labelReplay
      .replace('verified_local_name_199', 'verified_normalized_labels')
      .replace("1,'Old','Region',10,20", "1,'old','region',10,20")
      .replace("set city='Old';", "set city='  OLD ',state=' region ';");
    await db.exec(normalizedReplay);
    // A normalized payload is not an exact non-opted proof.
    await db.exec(
      normalizedReplay
        .replace('verified_normalized_labels', 'verified_location_221')
        .replace("<>'New' then raise exception 'Stale name restored'",
                 "<>'  OLD ' then raise exception 'Non-opted replay blocked'"),
    );
    // City groups cannot opt in on behalf of a venue.
    await db.exec(
      normalizedReplay
        .replace("'venue' entity_type,2 entity_id", "'city' entity_type,1 entity_id")
        .replace("<>'New' then raise exception 'Stale name restored'",
                 "<>'  OLD ' then raise exception 'Group normalized replay blocked'"),
    );
    // An independent point cannot match the receipt just because labels normalize.
    await db.exec(
      normalizedReplay
        .replace("set city='  OLD ',state=' region ';", "set city='  OLD ',state=' region ',latitude=11;")
        .replace("<>'New' then raise exception 'Stale name restored'",
                 "<>'  OLD ' then raise exception 'Changed point blocked'"),
    );
    await db.exec(splitGroup);
    await db.exec(
      splitGroup
        .replace("jsonb_build_array('2')", "jsonb_build_array('4')")
        .replace(
          "<>'New' then raise exception 'Stale name restored'",
          "<>'Old' then raise exception 'Nonmember blocked'",
        ),
    );
    await db.exec(locationReplay);
    await db.exec(
      stateReplay.replace(
        'do $test$',
        "insert into cities values (3,1,'Other','Wrong','real',null); do $test$",
      ),
    );
    await db.exec(
      stateReplay
        .replace(
          'do $test$',
          "insert into cities values (3,1,'Other','Different','real',null); do $test$",
        )
        .replace(
          "if not exists(select from pg_temp.venues where (city_id,city,state,latitude,longitude)=(1,'One','Right',10,20)) then raise exception 'Replay accepted';",
          "if not exists(select from pg_temp.venues where city_id=3) then raise exception 'Unverified state blocked';",
        ),
    );
    await db.exec(municipality);
    await db.exec(
      municipality
        .replaceAll('30,40', '10,20')
        .replaceAll('latitude=30', 'latitude=10')
        .replaceAll('longitude=40', 'longitude=20'),
    );
    expect(
      (
        await db.query(`select md5(prosrc) as body,md5(pg_get_functiondef(oid)) as definition,prosecdef,
          has_function_privilege('anon',oid,'EXECUTE') as anon_execute,
          has_function_privilege('authenticated',oid,'EXECUTE') as auth_execute,
          has_function_privilege('service_role',oid,'EXECUTE') as service_execute
          from pg_proc where oid=to_regprocedure('api_private.keep_verified_location_replay()')`)
      ).rows,
    ).toEqual([
      {
        body: '37ccef33314f2901db59d735d3efdbfc',
        definition: 'b8d0e459670b2984526adf4eb57b84cb',
        prosecdef: false,
        anon_execute: false,
        auth_execute: false,
        service_execute: false,
      },
    ]);
    expect(
      (
        await db.query(`select tgname,tgenabled,tgtype,md5(pg_get_triggerdef(oid)) as digest
          from pg_trigger where tgrelid='public.venues'::regclass
          and tgname='a0_keep_verified_location_replay'`)
      ).rows,
    ).toEqual([
      {tgname:'a0_keep_verified_location_replay',tgenabled:'O',tgtype:19,digest:'7601537095698bbf1edb7721c8c7740b'},
    ]);
  } finally {
    await db.close();
  }
}, 60_000);
