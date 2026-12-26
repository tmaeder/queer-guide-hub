import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { projectedEventMigrationSeedSql } from './seed-event-date-migration.mjs';

test('projected-event fixtures reject nonlocal databases', () => {
  for (const url of [
    undefined,
    'postgres://example.org/postgres',
    'postgres://xqeacpakadqfxjxjcewc.supabase.co/postgres',
  ]) {
    assert.throws(() => projectedEventMigrationSeedSql(url));
  }
});

test('immutable projected-event migration passes with local fixtures and preserves confirmed/past controls', () => {
  const pg =
    process.env.PG_BIN ??
    (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb')
      ? '/opt/homebrew/opt/postgresql@17/bin'
      : '/usr/lib/postgresql/16/bin');
  const directory = mkdtempSync(join(tmpdir(), 'qg-projected-fixture-'));
  const port = 55506;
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
        '-XqAt',
        '-v',
        'ON_ERROR_STOP=1',
        ...(transaction ? ['-1'] : []),
      ],
      input,
    );
  let started = false;
  try {
    run('initdb', ['-D', join(directory, 'db'), '-A', 'trust', '-U', 'postgres']);
    run('pg_ctl', [
      '-w',
      '-D',
      join(directory, 'db'),
      '-l',
      join(directory, 'server.log'),
      '-o',
      `-p ${port} -k ${directory} -h ''`,
      'start',
    ]);
    started = true;
    sql(`create table events(id uuid primary key,title text,slug text,event_type text,start_date timestamptz,
      created_at timestamptz default now(),duplicate_of_id uuid,is_public boolean,seo_indexable boolean);
      create table event_sources(id uuid primary key,event_id uuid,source_slug text,source_entity_id text);
      create table event_quality_issues(event_id uuid,status text,issue_code text,resolution text,resolved_at timestamptz);`);
    const migration = readFileSync(
      new URL('../../supabase/migrations/99991796205698_event_date_projected.sql', import.meta.url),
      'utf8',
    );
    assert.throws(() => sql(migration, true), /no event was marked projected/);
    const seed = projectedEventMigrationSeedSql(`postgres://postgres@127.0.0.1:${port}/postgres`);
    sql(seed);
    sql(seed);
    assert.equal(sql('select count(*) from events;').trim(), '3');
    sql(
      "insert into event_quality_issues values(md5('ci-projected-upcoming')::uuid,'open','edition_calendar_source_check',null,null);",
    );
    sql(migration, true);
    assert.equal(
      sql("select date_status from events where id=md5('ci-projected-upcoming')::uuid;").trim(),
      'projected',
    );
    assert.equal(sql("select count(*) from events where date_status='confirmed';").trim(), '2');
    assert.equal(
      sql('select resolution from event_quality_issues;').trim(),
      'date_marked_projected',
    );
    // Exercise the snapshot cleanup against the same FK enqueue that event merges run.
    sql(`alter table events add column venue_id uuid;
      create table venues(id uuid primary key,duplicate_of_id uuid);
      insert into venues values(md5('ci-valid-venue')::uuid,null);
      update events set venue_id=md5('ci-valid-venue')::uuid where id=md5('ci-projected-upcoming')::uuid;
      update events set venue_id=md5('ci-omitted-venue')::uuid where id<>md5('ci-projected-upcoming')::uuid;
      create table venue_quality_recompute_queue(venue_id uuid references venues(id));
      create function fixture_enqueue_old_venue() returns trigger language plpgsql as $$begin
        if old.venue_id is not null then insert into venue_quality_recompute_queue values(old.venue_id);end if;
        return new;end$$;
      create trigger fixture_enqueue after update of duplicate_of_id on events for each row execute function fixture_enqueue_old_venue();
      create table unified_tags(publication_role text,canonical_entity_type text,canonical_entity_id uuid,canonical_entity_path text,canonical_entity_reviewed_at timestamptz);
      ${['personalities', 'cities', 'countries', 'queer_villages', 'organizations', 'hotels', 'community_groups'].map((table) => `create table ${table}(id uuid,duplicate_of_id uuid);`).join('\n')}`);
    assert.throws(
      () => sql("update events set duplicate_of_id=md5('ci-keeper')::uuid;", true),
      /foreign key/,
    );
    // A capped geo_city_profiles sample leaves venues pointing at a missing city.
    sql(`create table geo_city_profiles(place_id uuid primary key,place_type text not null default 'city',region_name text);
      insert into geo_city_profiles values(md5('ci-kept-city')::uuid,'city','Kept');
      alter table venues add column city_id uuid references geo_city_profiles(place_id),add column note text;
      create table geonames_places(id integer primary key,name text not null,ascii_name text not null,country_code text not null,
        latitude double precision not null,longitude double precision not null,population bigint not null);
      alter table organizations add primary key(id);
      alter table venues add column city_place_id integer references geonames_places(id),
        add column organization_id uuid references organizations(id);
      set session_replication_role=replica;
      insert into venues(id,city_id) values(md5('ci-a')::uuid,md5('ci-kept-city')::uuid),(md5('ci-b')::uuid,md5('ci-omitted-city')::uuid);
      update venues set city_place_id=2761369,organization_id=md5('ci-omitted-org')::uuid where id=md5('ci-b')::uuid;`);
    const touchTwice = 'update venues set note=1;update venues set note=2;';
    assert.throws(() => sql(touchTwice, true), /venues_city_id_fkey/);
    const cleanup = readFileSync(
      new URL('./neutralize-dangling-redirects.sql', import.meta.url),
      'utf8',
    );
    sql(cleanup);
    sql(cleanup);
    assert.equal(sql('select count(*) from geo_city_profiles;').trim(), '2');
    assert.equal(
      sql("select count(*) from geo_city_profiles where region_name='Kept';").trim(),
      '1',
    );
    assert.equal(
      sql(
        "select city_place_id||':'||(organization_id is null) from venues where id=md5('ci-b')::uuid;",
      ).trim(),
      '2761369:true',
    );
    sql(touchTwice, true);
    assert.equal(sql('select count(*) from events where venue_id is not null;').trim(), '1');
    assert.equal(
      sql("select venue_id from events where id=md5('ci-projected-upcoming')::uuid;").trim(),
      sql("select md5('ci-valid-venue')::uuid;").trim(),
    );
    sql("update events set duplicate_of_id=md5('ci-keeper')::uuid;", true);
    assert.equal(sql('select count(*) from venue_quality_recompute_queue;').trim(), '1');
  } finally {
    if (started) run('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
    rmSync(directory, { recursive: true, force: true });
  }
});
