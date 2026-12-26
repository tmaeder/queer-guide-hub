import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const file = 'supabase/migrations/99991798304832_review_worklist_incremental_sync.sql';
const migration = readFileSync(file, 'utf8');
const block = (tag: string) => {
  const start = migration.indexOf(`do $${tag}$`);
  return migration.slice(start, migration.indexOf(`end $${tag}$;`, start) + `end $${tag}$;`.length);
};
const stateTable = migration.slice(
  migration.indexOf('create table if not exists api_private.review_worklist_sync_state'),
  migration.indexOf('revoke all on api_private.review_worklist_sync_state'),
);

/** The function being patched, reduced to the parts the patch anchors on. */
const refresh = `
create function public.refresh_admin_review_worklist() returns jsonb language plpgsql as $function$
declare v_union text; v_count integer; v_started timestamptz:=clock_timestamp();
begin
 v_union:='select * from public.src';
 create temporary table if not exists review_worklist_refresh_ids(id uuid primary key) on commit drop;
 truncate review_worklist_refresh_ids;
 execute format($q$
 with raw as (%s),
 grouped as (select md5(key)::uuid id,key case_key,'record'::text family,'admin'::text required_role,
  item,jsonb_build_array(item) members,md5(item::text) fingerprint,created_at from raw), saved as (
 insert into public.admin_review_cases(id) select id from grouped returning id)
 insert into review_worklist_refresh_ids select id from grouped
 $q$,v_union);
 get diagnostics v_count=row_count;
 update public.admin_review_cases c set active=false,updated_at=now()
 where active and not exists(select 1 from review_worklist_refresh_ids x where x.id=c.id);
 update public.admin_automations set last_run_at=v_started,last_run_status='success' where slug='review_worklist_refresh';
 return jsonb_build_object('cases',v_count,'elapsed_ms',extract(epoch from clock_timestamp()-v_started)*1000);
end $function$;`;

let db: PGlite;
const run = async () =>
  (await db.query<{ r: Record<string, number> }>('select public.refresh_admin_review_worklist() r'))
    .rows[0].r;
const one = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];

async function setup(budget?: string) {
  db = new PGlite();
  await db.exec(`create schema api_private;
   create table public.src(key text primary key,item jsonb,created_at timestamptz default now());
   create table public.admin_automations(slug text,last_run_at timestamptz,last_run_status text);
   create table public.admin_review_cases(id uuid primary key,case_key text,family text,stage text,required_role text,
    item jsonb,members jsonb,fingerprint text,active boolean,created_at timestamptz,updated_at timestamptz);
   ${stateTable} ${refresh}`);
  const patch = block('patch');
  if (budget) expect(patch).toContain("interval '100 seconds'");
  await db.exec(budget ? patch.replace("interval '100 seconds'", `interval '${budget}'`) : patch);
  await db.exec(
    `insert into src select 'k'||n,jsonb_build_object('n',n) from generate_series(1,130) n;`,
  );
}

describe('review worklist incremental sync', () => {
  beforeEach(() => setup());
  afterEach(() => db.close());

  it('writes everything in chunks, then rewrites nothing that did not change', async () => {
    expect(await run()).toMatchObject({ cases: 130, written: 130, pending: 0, closed: 0 });
    expect(await run()).toMatchObject({ cases: 130, written: 0, pending: 0, closed: 0 });
    await db.exec(`update src set item='{"n":"changed"}' where key='k7'`);
    expect(await run()).toMatchObject({ written: 1 });
  });

  it('closes a finished case and reopens it when its source returns', async () => {
    await run();
    await db.exec(`delete from src where key='k1'`);
    expect(await run()).toMatchObject({ closed: 1, written: 0 });
    await db.exec(`insert into src values('k1','{"n":1}')`);
    expect(await run()).toMatchObject({ closed: 0, written: 1 });
    expect(await one(`select count(*)::int n from admin_review_cases where active`)).toEqual({
      n: 130,
    });
  });

  it('refuses to patch a function whose shape it does not recognise', async () => {
    await db.exec(`create or replace function public.refresh_admin_review_worklist() returns jsonb
      language plpgsql as $f$ begin return '{}'; end $f$;`);
    await expect(db.exec(block('patch'))).rejects.toThrow(/anchor is not unique/);
  });
});

it('keeps closed cases and reports the rest as pending when the time budget is spent', async () => {
  await setup('0 seconds');
  await db.exec(
    `insert into admin_review_cases(id,case_key,active) values(md5('gone')::uuid,'gone',true)`,
  );
  expect(await run()).toMatchObject({ closed: 1, written: 0, pending: 130 });
  expect(
    await one(`select pending_writes,last_complete_at,last_run_at is not null ran
      from api_private.review_worklist_sync_state`),
  ).toEqual({ pending_writes: 130, last_complete_at: null, ran: true });
  await db.close();
});
