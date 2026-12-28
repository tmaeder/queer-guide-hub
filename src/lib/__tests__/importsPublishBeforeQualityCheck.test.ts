import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Runs the real gate (99991798450102) and the change on top of it in Postgres.
const read = (name: string) =>
  readFileSync(resolve(__dirname, '../../../supabase/migrations', name), 'utf8');
const gate = read('99991798450102_cms_quality_sync.sql');
const change = read('99991798456923_imports_publish_before_quality_check.sql');
const gateTable = gate.slice(
  gate.indexOf('create table public.cms_quality'),
  gate.indexOf('create index cms_quality_due'),
);
const gateFunctions = gate.slice(
  gate.indexOf('create function api_private.quality_snapshot'),
  gate.indexOf('do $$\ndeclare t text; cols text;'),
);
const rule = change.slice(0, change.indexOf('-- Publish what imports created'));
const release = change.slice(change.indexOf('-- Publish what imports created'));

const EDITOR = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const tables: [table: string, column: string][] = [
  ['events', 'is_public boolean'],
  ['marketplace_listings', 'status text'],
  ['cities', 'shell_status text'],
  ['cms_pages', 'workflow_state text'],
  ['guides', 'status text'],
  ['personalities', 'visibility text'],
];

let db: PGlite;
const as = (uid: string) => db.exec(`set test.uid = '${uid}'`);
const one = async <T>(sql: string) => (await db.query<{ v: T }>(sql)).rows[0]?.v;
const isPublic = (n: number) => one<boolean>(`select is_public v from events where id='${id(n)}'`);
const state = (n: number) =>
  one<string>(`select state v from cms_quality where source_id='${id(n)}'`);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.uid', true), '')::uuid$$;
    ${gateTable}
    ${gateFunctions}
    create table content_revisions (source_table text, source_id uuid, op text, actor_kind text);
    ${tables
      .map(
        ([
          t,
          column,
        ]) => `create table ${t} (id uuid primary key, title text, start_date timestamptz,
          end_date timestamptz, archived_at timestamptz, archived_reason text, created_at timestamptz default now(), duplicate_of_id uuid, ${column});
        create trigger cms_track_quality after insert or update or delete on ${t}
          for each row execute function api_private.track_quality();`,
      )
      .join('\n')}
  `);
});

describe('imports publish before the quality check', () => {
  it('reproduces the fault: the gate alone hides an imported event', async () => {
    await as('');
    await db.exec(`insert into events (id, title, is_public) values ('${id(1)}', 'Night', true)`);
    expect(await isPublic(1)).toBe(false);
  });

  it('keeps an imported event live and still queues its check', async () => {
    await db.exec(rule);
    await as('');
    await db.exec(`insert into events (id, title, is_public) values ('${id(1)}', 'Night', true)`);
    expect(await isPublic(1)).toBe(true);
    expect(await state(1)).toBe('pending');
    expect(await one(`select due_at is not null v from cms_quality`)).toBe(true);
  });

  it('hides an import in which a rule finds a serious fault', async () => {
    await db.exec(rule);
    await as('');
    await db.exec(`insert into events (id, title, is_public, start_date, end_date)
      values ('${id(1)}', 'Backwards', true, '2027-01-02', '2027-01-01'), ('${id(2)}', ' ', true, null, null)`);
    expect([await isPublic(1), await isPublic(2)]).toEqual([false, false]);
    expect([await state(1), await state(2)]).toEqual(['blocked', 'blocked']);
  });

  it('shows a live import with a failed check in the Quality view', async () => {
    await db.exec(rule);
    await as('');
    await db.exec(`insert into events (id, title, is_public) values ('${id(1)}', 'Night', true);
      update cms_quality set output='{"quality_score":20,"issues":[]}', due_at=null`);
    expect(await state(1)).toBe('blocked');
    expect(await isPublic(1)).toBe(true);
  });

  it('lets a job bring records back without aborting its batch', async () => {
    await as('');
    await db.exec(`insert into cities (id, title, shell_status) values ('${id(1)}', 'A', 'ghost');
      insert into marketplace_listings (id, title, status) values ('${id(2)}', 'B', 'inactive')`);
    const revive = `update cities set shell_status='real'; update marketplace_listings set status='active'`;
    await expect(db.exec(revive)).rejects.toThrow('Publication paused');
    await db.exec(rule);
    await db.exec(revive);
    expect(await one(`select status v from marketplace_listings`)).toBe('active');
    expect(await one(`select shell_status v from cities`)).toBe('real');
  });

  it('still makes a signed-in person wait for the check', async () => {
    await db.exec(rule);
    await as(EDITOR);
    await db.exec(`insert into events (id, title, is_public) values ('${id(1)}', 'By hand', true)`);
    expect(await isPublic(1)).toBe(false);
    await expect(db.exec(`update events set is_public=true`)).rejects.toThrow('Publication paused');
    await db.exec(`update cms_quality set output='{"quality_score":90,"issues":[]}', due_at=null`);
    await db.exec(`update events set is_public=true`);
    expect(await isPublic(1)).toBe(true);
  });

  it('never lets a job publish pages, guides or people unchecked', async () => {
    await db.exec(rule);
    await as('');
    for (const [table, column, live, held] of [
      ['cms_pages', 'workflow_state', 'published', 'draft'],
      ['guides', 'status', 'published', 'draft'],
      ['personalities', 'visibility', 'public', 'private'],
    ]) {
      await db.exec(
        `insert into ${table} (id, title, ${column}) values ('${id(1)}', 'X', '${live}')`,
      );
      expect(await one(`select ${column} v from ${table}`)).toBe(held);
      await expect(db.exec(`update ${table} set ${column}='${live}'`)).rejects.toThrow(
        'Publication paused',
      );
    }
  });

  it('releases what imports created meanwhile and nothing else', async () => {
    await as('');
    await db.exec(`insert into events (id, title, is_public) values
        ('${id(1)}', 'Import', true), ('${id(2)}', 'By hand', true), ('${id(3)}', 'Merged', true), ('${id(4)}', 'Refused', true);
      insert into marketplace_listings (id, title, status) values ('${id(5)}', 'Offer', 'active'), ('${id(6)}', 'Sold out', 'inactive'), ('${id(7)}', 'Gone later', 'active');
      update marketplace_listings set archived_at=created_at, archived_reason='inactive' where title='Offer';
      update marketplace_listings set archived_at=created_at + interval '1 minute' where title='Gone later';
      update events set duplicate_of_id='${id(1)}' where id='${id(3)}';
      update cms_quality set output='{"quality_score":60,"issues":[]}', decision='changes_requested' where source_id='${id(4)}';
      insert into content_revisions select 'events', id, 'I', case when title='By hand' then 'human' else 'system' end from events;
      insert into content_revisions select 'marketplace_listings', id, 'I', 'system' from marketplace_listings;`);
    await db.exec(rule);
    await db.exec(release);
    await db.exec(release);
    expect(await one(`select array_agg(title) v from events where is_public`)).toEqual(['Import']);
    expect(
      await one(`select array_agg(title) v from marketplace_listings where status='active'`),
    ).toEqual(['Offer']);
    expect(await one(`select count(archived_at)::int v from marketplace_listings`)).toBe(1);
    expect([await state(1), await state(5)]).toEqual(['pending', 'pending']);
  });
});
