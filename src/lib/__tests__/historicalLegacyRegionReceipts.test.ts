import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const migration = (name: string) => read('supabase/migrations/' + name + '.sql');
const fixture = (name: string) => read('src/lib/__tests__/fixtures/' + name + '.sql');

it('retains the seven already-applied legacy-region regressions in a disposable database only', async () => {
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
  } finally {
    await db.close();
  }
}, 60_000);
