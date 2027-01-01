import { eventArtworkMigrationSeedSql } from './seed-event-artwork-migration.mjs';
import { cityRefreshMigrationSeedSql, geoParentSeedSql } from './seed-city-refresh-migration.mjs';
import { reviewCronMigrationSeedSql } from './seed-review-cron-migration.mjs';
import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  collectFixtureSlugs,
  manifestSql,
  assertLocalDatabase,
  adminSeedSql,
} from './snapshot-fixtures.mjs';
import { glossaryCaptureSeedSql, snapshotSequenceResetSql } from './seed-glossary-migration.mjs';

test('glossary capture fixtures preserve native identity checks and existing records', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20261215194930_kinktionary_explainers_10.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const rows = JSON.parse(migration.match(/\$vocabulary\$([\s\S]*?)\$vocabulary\$/)[1]);
  const guard = migration.match(/do \$guard\$[\s\S]*?end \$guard\$;/)[0];
  for (const url of [
    undefined,
    'postgres://db.example.com/postgres',
    'postgres://localhost.example.com/postgres',
  ]) {
    assert.throws(() => glossaryCaptureSeedSql(url, migration));
  }
  assert.throws(() =>
    glossaryCaptureSeedSql('postgres://127.0.0.1/postgres', '$vocabulary${}$vocabulary$'),
  );
  assert.throws(() =>
    glossaryCaptureSeedSql(
      'postgres://127.0.0.1/postgres',
      '$vocabulary$[{"expected_id":"invalid","slug":"test"}]$vocabulary$',
    ),
  );
  const seed = glossaryCaptureSeedSql('postgres://127.0.0.1/postgres', migration);
  assert.throws(() => snapshotSequenceResetSql('postgres://db.example.com/postgres'), /loopback/);
  assert(!seed.includes(rows[0].description));
  const pg =
    process.env.PG_BIN ??
    (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb')
      ? '/opt/homebrew/opt/postgresql@17/bin'
      : '/usr/lib/postgresql/16/bin');
  const directory = mkdtempSync(join(tmpdir(), 'qg-glossary-capture-'));
  const run = (name, args, input) =>
    execFileSync(join(pg, name), args, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const sql = (input) =>
    run(
      'psql',
      [
        '-h',
        directory,
        '-p',
        '55489',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-X',
        '-At',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      input,
    );
  const literal = (value) => "'" + String(value).replaceAll("'", "''") + "'";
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
      `-p 55489 -k ${directory} -h ''`,
      'start',
    ]);
    started = true;
    sql(`create table public.unified_tags(id uuid primary key,name text not null,slug text unique not null,
      publication_role text not null,seo_indexable boolean,description text,status text default 'active',
      deprecated_at timestamptz,human_reviewed boolean,is_adult boolean,is_sensitive boolean,merged_into_id uuid,
      check ((status='active')=(deprecated_at is null)));
      create table public.tag_categories(id uuid,slug text);
      create table public._kink_copy as select * from jsonb_to_recordset(${literal(JSON.stringify(rows))}::jsonb)
        n(slug text,expected_id uuid,category_id uuid,category_slug text);
      insert into public.tag_categories(slug) select distinct category_slug from _kink_copy where category_id is null;
      insert into public.unified_tags(id,name,slug,publication_role,seo_indexable,description)
      values(${literal(rows[0].expected_id)},'Existing reviewed record',${literal(rows[0].slug)},'utility',true,'Preserve exact description');
      create table original as select * from unified_tags;`);
    assert.throws(() => sql(guard), /Canonical identity changed since capture/);
    sql(seed);
    sql(seed);
    sql(guard);
    assert.equal(sql(`select count(*) from unified_tags t join jsonb_to_recordset(${literal(JSON.stringify(rows))}::jsonb)
      n(expected_id uuid,name text,adult boolean) on n.expected_id=t.id
      where t.id<>${literal(rows[0].expected_id)} and (t.name is distinct from n.name
        or t.is_adult is distinct from n.adult or t.is_sensitive is distinct from n.adult
        or t.status<>'deprecated' or t.human_reviewed or t.seo_indexable)`).trim(), '0');
    assert.equal(sql('select count(*) from unified_tags').trim(), String(rows.length));
    assert.equal(
      sql(
        'select count(*) from (select * from original except select * from unified_tags) changed',
      ).trim(),
      '0',
    );
    assert.equal(sql('show session_replication_role').trim(), 'origin');
    sql(
      `update unified_tags set id='00000000-0000-4000-a000-000000000001' where slug=${literal(rows[1].slug)};`,
    );
    sql(seed);
    assert.throws(() => sql(guard), /Canonical identity changed since capture/);
    sql(`update unified_tags set id=${literal(rows[1].expected_id)} where slug=${literal(rows[1].slug)};
      update unified_tags set slug='ci-conflicting-slug' where id=${literal(rows[2].expected_id)};`);
    sql(seed);
    assert.throws(() => sql(guard), /Canonical identity changed since capture/);
    sql(`update unified_tags set slug=${literal(rows[2].slug)} where id=${literal(rows[2].expected_id)};
      update unified_tags set status='merged',deprecated_at=now(),merged_into_id=${literal(rows[0].expected_id)}
      where id=${literal(rows[1].expected_id)};`);
    sql(guard);
    const compilerGuard = readFileSync(new URL('../data-quality/compile-kinktionary-publication.mjs', import.meta.url), 'utf8')
      .match(/do \$guard\$[\s\S]*?end \$guard\$;/)[0];
    assert.throws(() => sql(compilerGuard), /Canonical identity changed since capture/);
    sql(`create table public.tag_slug_redirects(id bigserial primary key,old_slug text unique);
      insert into public.tag_slug_redirects(id,old_slug) values(3,'existing');
      select setval('public.tag_slug_redirects_id_seq',3,false);
      create table public.empty_identity(id bigint generated by default as identity(start with 10));
      create table public.descending_identity(id bigint generated by default as identity(start with -1 increment by -1));
      insert into public.descending_identity(id) values(-8);
      create sequence public.unowned_counter start with 41;`);
    assert.throws(
      () => sql("insert into public.tag_slug_redirects(old_slug) values('new')"),
      /duplicate key/,
    );
    sql(snapshotSequenceResetSql('postgres://127.0.0.1/postgres'));
    assert.equal(
      sql("insert into public.tag_slug_redirects(old_slug) values('new') returning id").split(
        '\n',
      )[0],
      '4',
    );
    assert.equal(
      sql('insert into public.empty_identity default values returning id').split('\n')[0],
      '10',
    );
    assert.equal(
      sql('insert into public.descending_identity default values returning id').split('\n')[0],
      '-9',
    );
    assert.equal(sql("select nextval('public.unowned_counter')").trim(), '41');
    assert.equal(
      sql('select old_slug from public.tag_slug_redirects where id=3').trim(),
      'existing',
    );
  } finally {
    try {
      if (started) run('pg_ctl', ['-w', '-D', join(directory, 'data'), 'stop', '-m', 'fast']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test('actual positive browser routes are prioritized, including regex redirects', () => {
  const slugs = collectFixtureSlugs();
  for (const slug of [
    'lesbian',
    'transgender',
    'bipoc',
    'checkpoint-zuerich',
    'scum-and-villainy-cantina',
    'lehighton',
    'demask',
    'supergayunderwear',
  ]) {
    assert(slugs.includes(slug), slug);
  }
});

test('the a11y route sweep detail pages are in the snapshot too', () => {
  const slugs = collectFixtureSlugs();
  for (const slug of [
    'le-mistral',
    'kaohsiung-pride-2027',
    'hankey-s-toys-big-pop-4-sizes-2ab51478',
    '12807-203758186',
    'lgl-office',
    'adams-point',
    's-o-paulo',
    'derek-jacobi',
    'community-resource',
  ]) {
    assert(slugs.includes(slug), slug);
  }
});

test('fixture discovery reads source without executing it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'snapshot-fixtures-'));
  try {
    writeFileSync(
      join(dir, 'fixture.spec.ts'),
      'throw new Error("must not run");\n' +
        "page.goto('/venues/fixture-a'); page.waitForURL(/\\/organizations\\/fixture-b/);",
    );
    assert.deepEqual(collectFixtureSlugs(dir), ['fixture-a', 'fixture-b']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sampling stays bounded and anonymous while retaining breadcrumb parents', () => {
  const sql = manifestSql({ slugs: ["fixture's"], rowCap: 3000 });
  assert(sql.includes("has_table_privilege('anon'"));
  const exporter = readFileSync(new URL('./db-snapshot.sh', import.meta.url), 'utf8');
  assert(exporter.includes('echo "set role anon;"'));
  assert(exporter.includes(String.raw`set request.jwt.claims = '{\"role\":\"anon\"}';`));
  assert(sql.includes("fixture''''s"));
  assert(sql.includes('public.venues'));
  assert(sql.includes('public.hotels'));
  assert(sql.includes('public.events'));
  assert(sql.includes('public.sti_profiles'));
  assert(sql.includes('public.substance_interactions'));
  assert(sql.includes('partition by subcategory_group,status,overview_eligible,content_rating'));
  assert(sql.includes("interval ''120 days''"));
  assert(sql.includes('limit 3000'));
  assert.throws(() => manifestSql({ rowCap: 0 }));
  assert.throws(() => manifestSql({ rowCap: NaN }));
});

test('tables with column grants export readable columns only, and never profiles', () => {
  const pg =
    process.env.PG_BIN ??
    (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb')
      ? '/opt/homebrew/opt/postgresql@17/bin'
      : '/usr/lib/postgresql/16/bin');
  const directory = mkdtempSync(join(tmpdir(), 'qg-snapshot-manifest-'));
  const run = (name, args, input) =>
    execFileSync(join(pg, name), args, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const connection = ['-h', directory, '-p', '55490', '-U', 'postgres', '-d', 'postgres'];
  const sql = (input) =>
    run('psql', [...connection, '-X', '-qAt', '-F', '|', '-v', 'ON_ERROR_STOP=1'], input);
  const data = join(directory, 'data');
  let started = false;
  try {
    run('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres']);
    run('pg_ctl', [
      '-w',
      '-D',
      data,
      '-l',
      join(directory, 'server.log'),
      '-o',
      `-p 55490 -k ${directory} -h ''`,
      'start',
    ]);
    started = true;
    sql(`create role anon;
      create table public.venues(id int, slug text, email text);
      create table public.hotels(id int, slug text, email text);
      create table public.organizations(id int, slug text, email text);
      create table public.cities(id int, slug text);
      create table public.profiles(id int, username text, email text);
      create table public.private_notes(id int);
      grant select(id, slug) on public.venues, public.hotels, public.organizations to anon;
      grant select on public.cities to anon;
      grant select(id, username) on public.profiles to anon;`);
    const exported = sql(manifestSql({ slugs: [] }))
      .trim()
      .split('\n')
      .map((line) => line.split('|').slice(0, 2).join(':'));
    assert.deepEqual(exported, [
      'cities:id,slug',
      'hotels:id,slug',
      'organizations:id,slug',
      'venues:id,slug',
    ]);
  } finally {
    try {
      if (started) run('pg_ctl', ['-w', '-D', data, 'stop', '-m', 'fast']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test('synthetic records cannot be seeded into production or lookalike hosts', () => {
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
    assert.doesNotThrow(() =>
      assertLocalDatabase('postgresql://postgres:local@' + hostname + ':54322/postgres'),
    );
  }
  for (const hostname of ['db.example.com', 'localhost.example.com', '127.0.0.1.example.com']) {
    assert.throws(() =>
      assertLocalDatabase('postgresql://postgres:local@' + hostname + '/postgres'),
    );
  }
});

test('admin fixtures contain static configuration and synthetic records, not production review data', () => {
  const config = JSON.parse(
    readFileSync(new URL('./review-configuration.json', import.meta.url), 'utf8'),
  );
  assert.equal(new Set(config.sources.map((row) => row.queue_key)).size, config.sources.length);
  assert(config.sources.length >= 18);
  const allowed = [
    'queue_key',
    'view_name',
    'label',
    'min_role',
    'risk',
    'public_impact',
    'sla_hours',
    'priority_weight',
    'can_reopen',
    'active',
    'lock_table',
  ];
  for (const row of config.sources) {
    assert(Object.keys(row).every((key) => allowed.includes(key)));
    assert.match(row.view_name, /^[a-z_]+$/);
  }
  const sql = adminSeedSql();
  assert(sql.includes('CI synthetic'));
  assert(sql.includes('refresh_admin_review_queue_counts()'));
  assert(sql.includes('refresh_admin_review_queue_top()'));
  assert(sql.includes("stage='ready'"));
});

test('compatible daily snapshots are reusable and source/fixture changes invalidate them', async () => {
  const { snapshotCacheKey } = await import('./snapshot-fixtures.mjs');
  const inputs = {
    day: '2026-10-22',
    manifest: 'fixture-query',
    snapshotScript: 'export-script',
    workflow: 'workflow',
  };
  const key = snapshotCacheKey(inputs);
  assert.equal(key, snapshotCacheKey({ ...inputs }));
  assert.notEqual(key, snapshotCacheKey({ ...inputs, manifest: 'new-fixture-query' }));
  assert.notEqual(key, snapshotCacheKey({ ...inputs, snapshotScript: 'new-export-script' }));
  assert.notEqual(key, snapshotCacheKey({ ...inputs, workflow: 'new-workflow' }));
  assert.notEqual(key, snapshotCacheKey({ ...inputs, day: '2026-10-23' }));
});

test('RPC fixture verification refuses to send credentials to a remote API', async () => {
  const { verifyLocalFixtures } = await import('./snapshot-fixtures.mjs');
  await assert.rejects(
    verifyLocalFixtures({ API_URL: 'https://production.example.com' }),
    /loopback/,
  );
});

test('main sync keeps the full glossary and only the four static registry exceptions', () => {
  const sql = manifestSql({ slugs: [] });
  assert(
    sql.includes(
      "c.relname <> all(ARRAY['unified_tags','admin_review_sources','admin_review_finding_codes','triage_sources','review_field_registry']::text[])",
    ),
  );
  assert(
    sql.includes(
      "or c.relname = any(ARRAY['admin_review_sources','admin_review_finding_codes','triage_sources','review_field_registry']::text[])",
    ),
  );
  assert(!sql.includes("'review_queue'"));
  assert.throws(() => manifestSql({ fullTables: ["tags'); drop table users; --"] }));
});

// The exported builder also enforces locality, not just the CLI entry point.
test('artwork migration dependencies refuse remote databases and never invoke providers', () => {
  assert.throws(
    () => eventArtworkMigrationSeedSql('postgresql://db.example.com/postgres'),
    /loopback/,
  );
  const sql = eventArtworkMigrationSeedSql('postgresql://127.0.0.1/postgres');
  assert(sql.includes("'command','select 1'"));
  assert(!sql.includes('http_post'));
  assert(!sql.includes('vault'));
});

test('city migration dependencies are local, bounded and have no network commands', () => {
  assert.throws(
    () => cityRefreshMigrationSeedSql('postgresql://db.example.com/postgres'),
    /loopback/,
  );
  const sql = cityRefreshMigrationSeedSql('postgresql://127.0.0.1/postgres');
  assert(sql.includes('select length('));
  assert(sql.includes('"batch_limit":60'));
  assert(sql.includes('city_qid_gap_link'));
  assert(sql.includes('city_alias_harvest'));
  assert(sql.includes('city_factual_sparql'));
  assert(!sql.includes('http_post'));
  assert(!sql.includes('vault'));
  assert(!sql.includes('https://'));
});

test('Review cron dependency refuses remote databases and stays paused', () => {
  assert.throws(
    () => reviewCronMigrationSeedSql('postgresql://db.example.com/postgres'),
    /loopback/,
  );
  const sql = reviewCronMigrationSeedSql('postgresql://127.0.0.1/postgres');
  assert(sql.includes("'system',false"));
  assert(sql.includes("'0-59/5 * * * *','paused'"));
  assert(sql.includes('"fn":"run_review_automatic_resolution"'));
  assert(sql.includes('on conflict(slug)do nothing'));
  assert(!sql.includes('cron.schedule'));
  assert(!sql.includes('http_post'));
});

test('public geography parent repair refuses nonlocal targets', () => {
  assert.throws(() => geoParentSeedSql('postgres://db.example.org/postgres'), /loopback/);
  assert.throws(() => geoParentSeedSql(undefined));
  assert.doesNotThrow(() => geoParentSeedSql('postgres://127.0.0.1/postgres'));
});
