import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { logoIdentityMigrationSeedSql } from './seed-logo-identity-migration.mjs';

test('logo fixtures reject missing and nonlocal database targets', () => {
  for (const url of [
    undefined,
    'postgres://example.org/postgres',
    'postgres://xqeacpakadqfxjxjcewc.supabase.co/postgres',
  ]) {
    assert.throws(() => logoIdentityMigrationSeedSql(url));
  }
});

test('the unchanged logo migration preserves synthetic chain controls and still detects missing logos', () => {
  const pg =
    process.env.PG_BIN ??
    (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb')
      ? '/opt/homebrew/opt/postgresql@17/bin'
      : '/usr/lib/postgresql/16/bin');
  const directory = mkdtempSync(join(tmpdir(), 'qg-logo-fixtures-'));
  const port = 55483;
  const run = (name, args, input) =>
    execFileSync(join(pg, name), args, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const sql = (input, transaction = false) =>
    run(
      'psql',
      [
        '-h',
        directory,
        '-p',
        String(port),
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-X',
        '-At',
        '-v',
        'ON_ERROR_STOP=1',
        ...(transaction ? ['-1'] : []),
      ],
      input,
    );
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/99991796147252_logo_identity_invariants.sql',
      import.meta.url,
    ),
    'utf8',
  );
  let started = false;
  try {
    run('initdb', ['-D', join(directory, 'data'), '-A', 'trust', '-U', 'postgres']);
    run('pg_ctl', [
      '-w',
      '-D',
      join(directory, 'data'),
      '-l',
      join(directory, 'server.log'),
      '-o',
      `-p ${port} -k ${directory} -h ''`,
      'start',
    ]);
    started = true;
    sql(`create schema api_private; create schema cron;
create role anon; create role authenticated; create role service_role;
create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
create table data_invariants(slug text primary key,entity text,risk text,description text,baseline int);
create table venues(id uuid primary key,name text not null,slug text unique not null,address text not null,
 city text not null,country text not null,category text not null,website text,logo_url text,
 logo_fetched_at timestamptz,duplicate_of_id uuid,updated_at timestamptz default now());
create table content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table data_invariant_runs(slug text,dry_run bool,examined int,violations int,repaired int,sample jsonb);
create table automation_accuracy_rules(reason text primary key,verifier text);
create table admin_automations(slug text primary key,name text,managed_by text,enabled bool,trigger jsonb,action jsonb,schedule text);
insert into venues(id,name,slug,address,city,country,category,website,logo_url)
select md5(n::text)::uuid,name,'existing-'||n,'address','city','US','hotel',site,logo
from (values
 (1,'Existing venue','https://existing.test','https://example.invalid/existing.svg'),
 (2,'Wrong platform','https://agendaq.fr','https://example.invalid/platform.svg'),
 (3,'Orchid','https://orchid.test','https://example.invalid/shared.svg'),
 (4,'Granite','https://granite.test','https://example.invalid/shared.svg'),
 (5,'Human approved','https://agendaq.fr','https://example.invalid/human.svg')) f(n,name,site,logo);
insert into content_revisions values('venues',md5('5')::uuid,'human',array['logo_url']);
create table existing_before as select * from venues where id=md5('1')::uuid;`);
    assert.throws(() => sql(migration, true), /chain logos were removed/);

    const seed = logoIdentityMigrationSeedSql(`postgres://postgres@127.0.0.1:${port}/postgres`);
    sql(seed);
    sql(seed);
    assert.equal(
      sql("select count(*) from venues where slug like 'ci-logo-identity-chain-%'").trim(),
      '50',
    );
    assert.equal(
      sql(
        'select count(*) from (select * from existing_before except select * from venues) changed',
      ).trim(),
      '0',
    );
    sql(migration, true);
    assert.equal(
      sql(
        "select count(*) from venues where slug like 'ci-logo-identity-chain-%' and logo_url is not null",
      ).trim(),
      '50',
    );
    assert.equal(
      sql(
        "select count(*) from venues where id in(md5('2')::uuid,md5('3')::uuid,md5('4')::uuid) and logo_url is null",
      ).trim(),
      '3',
    );
    assert.equal(
      sql(
        "select count(*) from venues where id=md5('5')::uuid and logo_url='https://example.invalid/human.svg'",
      ).trim(),
      '1',
    );
    assert.equal(sql('select count(*) from admin_review_repairs').trim(), '3');

    sql("update venues set logo_url=null where slug='ci-logo-identity-chain-1'");
    assert.throws(
      () => sql(migration.slice(migration.indexOf('do $verify$'))),
      /chain logos were removed/,
    );
  } finally {
    try {
      if (started) run('pg_ctl', ['-w', '-D', join(directory, 'data'), 'stop', '-m', 'fast']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
