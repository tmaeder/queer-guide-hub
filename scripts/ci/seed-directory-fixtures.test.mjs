import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { directoryFixtureSql } from './seed-directory-fixtures.mjs';
import {
  directoryRoute,
  directoryName,
  directoryVenueSlugOverride,
} from './directory-fixture-routes.mjs';
import { localDirectoryAdminSeedSql } from './local-directory-admin-seed.mjs';
import { adminSeedSql } from './snapshot-fixtures.mjs';

const env = {
  QG_CI_LOCAL_ONLY: '1',
  QG_CI_LOCAL_DB_PORT: '54322',
  DB_URL: 'postgresql://local:synthetic@127.0.0.1:54322/postgres',
  E2E_TAXONOMY_DB_URL: 'postgresql://local:synthetic@127.0.0.1:54322/postgres',
  E2E_BASE_URL: 'http://127.0.0.1:4173',
  VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
  VITE_SEARCH_PROXY_URL: 'http://127.0.0.1:4175',
  VITE_ASSISTANT_URL: 'http://127.0.0.1:4176',
  VITE_SUPABASE_ANON_KEY: 'synthetic',
  QG_CI_LOCAL_ANON_SHA256: createHash('sha256').update('synthetic').digest('hex'),
  E2E_ADMIN_EMAIL: 'ci-admin@example.test',
  E2E_ADMIN_PASSWORD: 'a'.repeat(32),
  CI_DIRECTORY_ADMIN_ID: '00000000-0000-4000-a000-000000004699',
};

test('local route mapping and fixture preflight are fail-closed, nightly real routes unchanged', () => {
  for (const change of [
    { QG_CI_LOCAL_ONLY: '' },
    { DB_URL: 'postgres://db.example.invalid/postgres' },
    { QG_CI_LOCAL_DB_PORT: '54323' },
    { CI_DIRECTORY_ADMIN_ID: 'invalid' },
    { PROD_DB_URL: 'synthetic' },
  ])
    assert.throws(() => directoryFixtureSql({ ...env, ...change }));
  for (const change of [
    { QG_CI_LOCAL_ONLY: '' },
    { E2E_BASE_URL: 'https://example.invalid' },
    { VITE_SUPABASE_URL: 'https://example.invalid' },
    { VITE_SEARCH_PROXY_URL: 'https://example.invalid' },
  ])
    assert.throws(() => directoryRoute('/venues/le-mistral', { ...env, ...change }));
  assert.equal(directoryRoute('/venues/le-mistral', env), '/venues/ci-venue-rich');
  assert.equal(
    directoryRoute('/venues/le-mistral', { E2E_BASE_URL: 'https://queer.guide' }),
    '/venues/le-mistral',
  );
  assert.equal(
    directoryRoute('/marketplace/merchants/supergayunderwear.com', env),
    '/marketplace/merchants/dual.example.invalid',
  );
  assert.equal(directoryName('demask.com', env), 'dual.example.invalid');
  assert.throws(
    () => directoryVenueSlugOverride({ ...env, E2E_VENUE_SLUG: 'scum-and-villainy-cantina' }),
    /rich synthetic/,
  );
  assert.equal(
    directoryVenueSlugOverride({ ...env, E2E_VENUE_SLUG: 'ci-venue-rich' }),
    'ci-venue-rich',
  );
  assert.equal(
    directoryVenueSlugOverride({
      E2E_BASE_URL: 'https://queer.guide',
      E2E_VENUE_SLUG: 'scum-and-villainy-cantina',
    }),
    'scum-and-villainy-cantina',
  );
  const original = adminSeedSql();
  const actual = localDirectoryAdminSeedSql(env, original);
  assert.equal(
    actual
      .replace(
        "('ci-venue-rich','ci-venue-ordinary','ci-venue-dual','ci-venue-sparse')",
        "('scum-and-villainy-cantina','checkpoint-zuerich','demask','lehighton')",
      )
      .replace("where slug='ci-organization-dual'", "where slug='supergayunderwear'"),
    original,
  );
  assert.throws(
    () =>
      localDirectoryAdminSeedSql(
        env,
        original.replace("where slug='supergayunderwear'", "where slug='changed'"),
      ),
    /anchor/,
  );
  assert.throws(() => localDirectoryAdminSeedSql(env, original + original), /anchor/);
});

test('independent synthetic controls use real admission trigger/RPC and anonymous restrictive policies', async () => {
  const db = new PGlite();
  try {
    // Minimal synthetic table shapes; actual native intake, log, admin, visibility
    // and RLS source below, not a fabricated success handler.
    await db.exec(`
      create role anon;create role authenticated;create role service_role;
      create schema auth;create schema api_private;
      grant usage on schema api_private,auth to anon,authenticated,service_role;
      create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql as $$select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
      create table public.user_roles(user_id uuid,role text);
      create function api_private.is_admin(u uuid) returns boolean language sql security definer as $$select exists(select 1 from public.user_roles where user_id=u and role='admin')$$;
      create table countries(id uuid primary key,code text);
      create table cities(id uuid primary key,country_id uuid,slug text,shell_status text,seo_indexable boolean,duplicate_of_id uuid);
      insert into countries values('00000000-0000-4000-a000-000000004701','DE');
      insert into cities values('00000000-0000-4000-a000-000000004702','00000000-0000-4000-a000-000000004701','berlin','real',true,null);
      insert into auth.users values('${env.CI_DIRECTORY_ADMIN_ID}','ci-admin@example.test');
      insert into user_roles values('${env.CI_DIRECTORY_ADMIN_ID}','admin');
      create table organizations(id uuid primary key,name text,slug text unique,status text,website text,website_domain text,address text,description text,editorial_long text,primary_venue_id uuid,city_id uuid,country_id uuid,safety_gated boolean default false,gated_location_private boolean default false,duplicate_of_id uuid);
      insert into cities values(gen_random_uuid(),gen_random_uuid(),'maspalomas','real',true,null);
      create table hotels(id uuid primary key,name text,slug text unique,hotel_type text,city text,city_id uuid,country text,country_id uuid,latitude numeric,longitude numeric,description text,verified boolean,lgbtq_friendly boolean);
      grant select on hotels to anon;
      create table venues(id uuid primary key,latitude numeric,longitude numeric,name text,slug text unique,category text,review_status text,address text,description text,website text,organization_id uuid,city_id uuid,country_id uuid,hours jsonb,amenities text[],is_featured boolean default false,data_source text,images text[],safety_gated boolean default false,gated_location_private boolean default false,duplicate_of_id uuid,enrichment_status jsonb default '{}');
      create table review_queue(review_type text,entity_type text,entity_id uuid,status text,resolved_by uuid,resolved_at timestamptz);
      insert into venues(id,name,slug) values(gen_random_uuid(),'Existing','lehighton');
      alter table venues enable row level security;alter table organizations enable row level security;
      grant select on venues,organizations to anon,authenticated;
      create policy venue_base on venues for select to anon,authenticated using(review_status='approved' and not safety_gated);
      create policy org_base on organizations for select to anon,authenticated using(status='active' and not safety_gated);
    `);
    const native = readFileSync(
      new URL('../../supabase/migrations/99991798623981_directory_access.sql', import.meta.url),
      'utf8',
    );
    const begin = native.indexOf('create table if not exists api_private.directory_decisions');
    const end = native.indexOf('-- This definer RPC bypasses table RLS');
    const adminStart = native.indexOf('create or replace function api_private.directory_admin');
    const adminEnd = native.indexOf('-- Bounds and ordering', adminStart);
    assert.ok(begin >= 0 && end > begin && adminStart >= 0 && adminEnd > adminStart);
    await db.exec(native.slice(begin, end) + native.slice(adminStart, adminEnd));
    const sql = directoryFixtureSql(env);
    assert.doesNotMatch(
      sql,
      /session_replication_role|supergayunderwear|scum-and-villainy|le-mistral|checkpoint-zuerich|demask|lehighton/,
    );
    await db.exec(sql);
    assert.equal(
      (
        await db.query(
          "select count(distinct hotel_type)::int n from hotels where city='Maspalomas'",
        )
      ).rows[0].n,
      3,
    );
    assert.equal(
      (
        await db.query(
          'select count(*)::int n from venues where latitude is not null and longitude is not null',
        )
      ).rows[0].n,
      4,
    );
    assert.deepEqual(
      (await db.query('select city,count(*)::int n from hotels group by city order by city')).rows,
      [
        { city: 'Berlin', n: 20 },
        { city: 'Maspalomas', n: 6 },
      ],
    );
    const before = (
      await db.query('select * from api_private.directory_decisions order by kind,entity_id')
    ).rows;
    assert.equal(before.length, 5);
    assert.ok(before.every((r) => r.verdict === 'supported' && r.revision === 2));
    await db.exec(sql);
    assert.deepEqual(
      (await db.query('select * from api_private.directory_decisions order by kind,entity_id'))
        .rows,
      before,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from venues where slug='lehighton' and name='Existing'",
        )
      ).rows[0].n,
      1,
    );
    await db.exec("update venues set hours=null where slug='ci-venue-rich'");
    await assert.rejects(() => db.exec(sql), /shape or identity mismatch/);
    await db.exec('rollback');
  } finally {
    await db.close();
  }
});
