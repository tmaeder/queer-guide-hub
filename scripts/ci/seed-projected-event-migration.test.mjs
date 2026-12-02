import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { projectedEventMigrationSeedSql } from './seed-projected-event-migration.mjs';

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
  } finally {
    if (started) run('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
    rmSync(directory, { recursive: true, force: true });
  }
});
