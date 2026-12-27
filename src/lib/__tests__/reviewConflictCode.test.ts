/** Guards 99991798384136: PostgREST repeats a call that fails with 40001, without a limit. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql'));
const own = files.find((f) => f.endsWith('_review_conflicts_answer_at_once.sql'))!;
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('no later migration reports a stale save as 40001', () => {
  const strip = (sql: string) => sql.replace(/^\s*--.*$/gm, '');
  const bad = files
    .filter((f) => f > own)
    .filter((f) =>
      /errcode\s*=\s*'(40001|serialization_failure)'/i.test(
        strip(readFileSync(join(DIR, f), 'utf8')),
      ),
    );
  expect(bad, "use errcode = 'PT409'").toEqual([]);
});

describe('the migration on the shapes it patches', () => {
  let db: PGlite;
  const code = async (sql: string) => {
    try {
      await db.query(sql);
      return 'ok';
    } catch (error) {
      return (error as { code: string }).code;
    }
  };
  const status = async (args: string) =>
    (await db.query<{ s: unknown }>(`select public.get_admin_review_status(${args}) s`)).rows[0].s;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema api_private; create schema auth;
      create type app_role as enum('admin','moderator','editor');
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('t.uid',true),'')::uuid$$;
      create function has_any_role_jwt(app_role[]) returns boolean language sql as 'select true';
      create function review_case_can_read(text) returns boolean language sql as 'select true';
      create function review_case_sources_authorized(jsonb) returns boolean language sql as 'select true';
      create table admin_review_cases(id uuid,active boolean,members jsonb,fingerprint text,required_role text);
      create table admin_review_sources(queue_key text,active boolean);
      create table admin_review_decisions(item_id uuid,actor_kind text,decided_at timestamptz default now());
      create table admin_review_repairs(entity_id uuid,created_at timestamptz default now());
      create table source_rows(id uuid);
      create function admin_review_item(text,p uuid) returns jsonb language sql as 'select to_jsonb(s) from public.source_rows s where id=p';
      create function api_private.get_admin_review_item(text,p uuid) returns jsonb language sql as 'select public.admin_review_item($1,p)';
      create function api_private.get_admin_review_group_details(uuid) returns jsonb language sql as 'select null::jsonb';
      create function save_a() returns int language plpgsql as $f$ begin raise exception 'stale' using errcode='40001'; end $f$;
      create function api_private.save_b() returns int language plpgsql security definer set search_path to '' as $f$ begin raise exception 'stale' using ERRCODE = '40001'; end $f$;
      revoke all on function api_private.save_b() from public; grant execute on function api_private.save_b() to authenticated;
      create function batch() returns text language plpgsql as $f$ begin begin perform public.save_a(); exception when data_exception or serialization_failure then return 'skipped'; end; return 'saved'; end $f$;
      insert into admin_review_sources values('event-quality',true);
      insert into source_rows values('${id(1)}');
      insert into admin_review_cases values
        ('${id(11)}',true,'[{"queue_type":"event-quality","id":"${id(1)}"}]','f','admin'),
        ('${id(12)}',true,'[{"queue_type":"event-quality","id":"${id(2)}"}]','f','admin');
      insert into admin_review_repairs values('${id(2)}');
      insert into admin_review_decisions values('${id(3)}','staff');`);
    const sql = readFileSync(join(DIR, own), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`set t.uid='${id(99)}'`);
  }, 60_000);
  afterAll(() => db.close());

  it('answers a stale save with PT409 and keeps rights and settings', async () => {
    expect(await code('select save_a()')).toBe('PT409');
    expect(await code('select api_private.save_b()')).toBe('PT409');
    const { rows } = await db.query<{ d: boolean; a: boolean; n: boolean; c: string[] }>(
      `select prosecdef d, has_function_privilege('authenticated',oid,'execute') a,
        has_function_privilege('anon',oid,'execute') n, proconfig c from pg_proc where proname='save_b'`,
    );
    expect(rows[0]).toEqual({ d: true, a: true, n: false, c: ['search_path=""'] });
  });
  it('a batch still skips the stale row', async () => {
    expect((await db.query<{ batch: string }>('select batch()')).rows[0].batch).toBe('skipped');
  });
  it('reads the source row, not the case list', async () => {
    expect(await status(`'event-quality','${id(1)}','${id(11)}','f'`)).toEqual({
      open: true,
      changed: false,
      decided_by: null,
    });
    expect(await status(`'event-quality','${id(1)}','${id(11)}','old'`)).toMatchObject({
      open: true,
      changed: true,
    });
    // The case is still listed as active although its finding is gone.
    expect(await status(`'event-quality','${id(2)}','${id(12)}','f'`)).toMatchObject({
      open: false,
      decided_by: 'automation',
    });
    expect(await status(`'event-quality','${id(3)}'`)).toMatchObject({
      open: false,
      decided_by: 'staff',
    });
    expect(await status(`'unknown-queue','${id(3)}'`)).toMatchObject({ open: null });
  });
  it('is for staff only', async () => {
    await db.exec(`set t.uid=''`);
    expect(await code(`select get_admin_review_status('event-quality','${id(1)}')`)).toBe('42501');
  });
});
