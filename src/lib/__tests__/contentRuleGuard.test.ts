/** Runs the real guard: a test run must leave nothing behind, and a rule that goes wild must undo itself. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_content_rule_guard.sql'))!,
  ),
  'utf8',
);
let db: PGlite;
const one = async <T>(q: string) => (await db.query<{ r: T }>(q)).rows[0].r;
const run = (preview = false) =>
  one<Record<string, unknown>>(
    `select api_private.run_content_rule('city_airport_link',${preview}) r`,
  );
const changed = () => one<number>(`select count(*)::int r from cities where name like 'x%'`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth; create schema extensions; create schema cron;
    create type app_role as enum('admin','moderator');
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function has_role_jwt(app_role) returns boolean language sql as $$select coalesce(current_setting('test.admin',true),'')='1'$$;
    create table admin_automations(slug text unique,name text,description text,enabled boolean,trigger jsonb,schedule text,action jsonb,conditions jsonb,managed_by text);
    create table cron.job(jobid bigint generated always as identity,jobname text,schedule text,command text,active boolean default true);
    create function cron.schedule(n text,s text,c text) returns bigint language sql as 'insert into cron.job(jobname,schedule,command) values(n,s,c) returning jobid';
    create function cron.alter_job(job_id bigint,command text) returns void language sql as 'update cron.job j set command=$2 where jobid=$1';
    create table content_revisions(id uuid default gen_random_uuid(),seq bigint generated always as identity,source_table text,source_id uuid,op char,
      before jsonb,after jsonb,changed_fields text[],actor_kind text,actor text,created_at timestamptz default now());
    create table cities(id uuid primary key default gen_random_uuid(),name text);
    create function api_private.jev_record(t text,i uuid) returns jsonb language sql as $$select to_jsonb(c) from public.cities c where id=i$$;
    create function log() returns trigger language plpgsql as $$begin
      insert into public.content_revisions(source_table,source_id,op,before,after,changed_fields,actor_kind,actor)
      values('cities',new.id,'U',jsonb_build_object('name',old.name),jsonb_build_object('name',new.name),'{name}','system',current_setting('app.actor',true)); return null; end$$;
    create trigger t after update on cities for each row execute function log();
    create function run_city_airport_link(n int) returns int language plpgsql as $$begin
      if n<0 then raise exception 'broken rule'; end if;
      update public.cities set name='x'||name where id in (select id from public.cities where name not like 'x%' limit n); return 1; end$$;
    insert into admin_automations(slug,action) values
      ('city_airport_link','{"type":"rpc","command":"set statement_timeout=''300s''; SELECT public.run_city_airport_link(400);"}'),
      ('event_geo_fill','{"type":"cron","command":"select net.http_post(1);"}'),
      ('event_city_link','{"type":"cron","command":"select 1; select 2"}');
    insert into cron.job(jobname,command) select slug,action->>'command' from admin_automations;`);
  await db.exec(SQL);
}, 60_000);
beforeEach(async () => {
  await db.exec(`truncate cities,content_revisions,content_rule_runs; insert into cities(name) select 'c'||g from generate_series(1,1000) g;
    update content_rule_guards set mode='live',adopted_at=now()-interval '30 days',max_per_day=null,allowed_until=null,preview_requested_at=null,halted_at=null`);
});
afterAll(() => db.close());

it('wraps one SELECT, keeps its timeout, and refuses everything else', async () => {
  expect(await one(`select command r from cron.job where jobname='city_airport_link'`)).toBe(
    `set statement_timeout='300s'; select api_private.run_content_rule('city_airport_link');`,
  );
  expect(
    await one(`select action->>'command' r from admin_automations where slug='city_airport_link'`),
  ).toContain('run_content_rule');
  expect(await one('select array_agg(slug) r from content_rule_guards')).toEqual([
    'city_airport_link',
  ]);
  expect(await one(`select api_private.content_rule_adopt('city_airport_link') r`)).toBe('already');
});

it('a test run records what would change and changes nothing', async () => {
  expect(await run(true)).toMatchObject({ kind: 'preview', records: 400 });
  expect(await changed()).toBe(0);
  expect(await one('select count(*)::int r from content_revisions')).toBe(0);
  const saved = await one<{ fields: unknown; sample: { changes: unknown }[] }>(
    'select to_jsonb(x) r from content_rule_runs x',
  );
  expect(saved.fields).toEqual({ 'cities.name': 400 });
  expect(saved.sample).toHaveLength(20);
  expect(saved.sample[0]).toMatchObject({ label: expect.stringMatching(/^xc/) });
  expect(saved.sample[0].changes).toMatchObject({ name: { from: expect.stringMatching(/^c/) } });
});

it('stops and undoes a run far above the busiest recent day, until an admin allows it', async () => {
  // Busiest day 50: the limit is the floor of 300, the rule wants 400.
  await db.exec(
    `insert into content_rule_runs(slug,kind,started_at,records) values('city_airport_link','live',now()-interval '3 days',50)`,
  );
  expect(await run()).toMatchObject({ kind: 'halted', records: 400, day_limit: 300 });
  expect(await changed()).toBe(0);
  expect(await run()).toEqual({ skipped: 'halted' });
  await expect(
    db.query(`select admin_content_rule_set('city_airport_link','live')`),
  ).rejects.toThrow('Admin access required');
  await db.exec(`set test.admin='1'; select admin_content_rule_set('city_airport_link','live')`);
  expect(await run()).toMatchObject({ kind: 'live', records: 400 });
  expect(await changed()).toBe(400);
  expect(await one('select actor r from content_revisions limit 1')).toBe(
    'system:rule:city_airport_link',
  );
});

it('counts the whole day, not one run', async () => {
  await db.exec(`update content_rule_guards set max_per_day=700`);
  expect(await run()).toMatchObject({ kind: 'live' });
  expect(await run()).toMatchObject({ kind: 'halted', day_total: 400 });
  expect(await changed()).toBe(400);
});

it('lets normal volume through and leaves a failing rule failing', async () => {
  await db.exec(
    `insert into content_rule_runs(slug,kind,started_at,records) values('city_airport_link','live',now()-interval '3 days',200)`,
  );
  expect(await run()).toMatchObject({ kind: 'live', day_limit: 600 });
  await db.exec(`update content_rule_guards set command='SELECT public.run_city_airport_link(-1)'`);
  await expect(run()).rejects.toThrow('broken rule');
  await db.exec(`update content_rule_guards set preview_requested_at=now()`);
  await db.exec('select api_private.content_rule_preview_tick()');
  expect(await one(`select error r from content_rule_runs where kind='failed'`)).toBe(
    'broken rule',
  );
  await db.exec(
    `update content_rule_guards set command='SELECT public.run_city_airport_link(400)'`,
  );
});

it('in preview mode a scheduled run changes nothing and runs at most once an hour', async () => {
  await db.exec(`update content_rule_guards set mode='preview'`);
  expect(await run()).toMatchObject({ kind: 'preview' });
  expect(await run()).toEqual({ skipped: 'recent_preview' });
  expect(await changed()).toBe(0);
});

it('reports a rule that lost its guard, and can be released', async () => {
  const s = () => one<Record<string, unknown>>('select content_rule_signals() r');
  expect(await s()).toMatchObject({ rules: 1, halted: [], unguarded: [] });
  const guarded = await one<string>(
    `select command r from cron.job where jobname='city_airport_link'`,
  );
  await db.exec(
    `update cron.job set command='SELECT 1' where jobname='city_airport_link'; update content_rule_guards set mode='halted'`,
  );
  expect(await s()).toMatchObject({
    halted: [{ slug: 'city_airport_link' }],
    unguarded: ['city_airport_link'],
  });
  await db.query(`update cron.job set command=$1 where jobname='city_airport_link'`, [guarded]);
  expect(await one(`select api_private.content_rule_release('city_airport_link') r`)).toBe(
    'released',
  );
  expect(await one(`select command r from cron.job where jobname='city_airport_link'`)).toBe(
    `set statement_timeout='300s'; SELECT public.run_city_airport_link(400);`,
  );
});
