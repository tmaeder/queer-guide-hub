import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const fixture = readFileSync('scripts/ci/restore-local-entity-email-guard.sql', 'utf8');
const original = readFileSync(
  'supabase/migrations/99991798713605_entity_email_column_lockdown.sql',
  'utf8',
);
const originalFunction = original.match(
  /create or replace function api_private\.entity_email_grant_guard\(\)[\s\S]*?\$\$;/,
)?.[0];
if (!originalFunction) throw new Error('Exact original guard function not found');
const containerGuard =
  / {2}if current_user <> 'supabase_admin'[\s\S]*?then\n {4}raise exception 'Local email guard requires the validated isolated container';\n {2}end if;/;
if (!containerGuard.test(fixture)) throw new Error('Local container guard not found');
// Only this disposable in-memory PostgreSQL fixture lacks the container and
// pg_cron infrastructure. The unmodified SQL is tested separately for refusal.
const synthetic = fixture.replace(
  containerGuard,
  "  if false then raise exception 'synthetic local proof'; end if;",
);

async function database() {
  const db = new PGlite();
  await db.exec(`
    create schema api_private;
    create role fixture_viewer nologin;
    create table public.synthetic_venue (id integer, email text);
    create table public.test_trigger_calls (id integer);
    create function api_private.enforce_entity_email_grants() returns void language plpgsql as $$
    begin
      insert into public.test_trigger_calls values (1);
      revoke select on public.synthetic_venue from fixture_viewer;
      grant select (id) on public.synthetic_venue to fixture_viewer;
    end $$;
    ${originalFunction}
    create temp table qg_ci_local_cron_proof(port integer not null,container_id text not null);
    insert into qg_ci_local_cron_proof values (54321,'${'a'.repeat(64)}');
  `);
  return db;
}

const trigger = async (db: PGlite) =>
  (
    await db.query(
      "select evtevent,evtenabled,evttags,evtfoid::regprocedure::text f, evtowner::regrole::text owner from pg_event_trigger where evtname='entity_email_grant_guard'",
    )
  ).rows;

describe('restore exact entity email event trigger for disposable snapshots', () => {
  it('refuses unvalidated database access, without creating a trigger', async () => {
    const db = await database();
    try {
      await expect(db.exec(fixture)).rejects.toThrow(/validated isolated container/);
      await db.exec('rollback');
      expect(await trigger(db)).toEqual([]);
    } finally {
      await db.close();
    }
  }, 20_000);

  it('restores the exact trigger idempotently and uses the real original trigger body for DDL', async () => {
    const db = await database();
    try {
      await db.exec(synthetic);
      await db.exec(synthetic);
      expect(await trigger(db)).toEqual([
        {
          evtevent: 'ddl_command_end',
          evtenabled: 'O',
          evttags: ['ALTER TABLE', 'GRANT', 'REVOKE'],
          f: 'api_private.entity_email_grant_guard()',
          owner: 'postgres',
        },
      ]);
      await db.exec('alter table public.synthetic_venue add column marker text');
      await db.exec('grant select on public.synthetic_venue to fixture_viewer');
      await db.exec('revoke select on public.synthetic_venue from fixture_viewer');
      expect(
        (await db.query('select count(*)::int n from public.test_trigger_calls')).rows,
      ).toEqual([{ n: 3 }]);
      expect(
        (
          await db.query(
            "select has_column_privilege('fixture_viewer','public.synthetic_venue','id','SELECT') as visible, has_column_privilege('fixture_viewer','public.synthetic_venue','email','SELECT') as hidden",
          )
        ).rows,
      ).toEqual([{ visible: true, hidden: false }]);
    } finally {
      await db.close();
    }
  }, 20_000);

  it('refuses an existing disabled trigger without modifying it', async () => {
    const db = await database();
    try {
      await db.exec(synthetic);
      await db.exec('alter event trigger entity_email_grant_guard disable');
      await expect(db.exec(synthetic)).rejects.toThrow(
        /Unexpected local entity email event trigger definition/,
      );
      await db.exec('rollback');
      expect((await trigger(db))[0]).toMatchObject({ evtenabled: 'D' });
    } finally {
      await db.close();
    }
  }, 20_000);

  it('rejects an identical function with the wrong owner', async () => {
    const db = await database();
    try {
      await db.exec('alter function api_private.entity_email_grant_guard() owner to fixture_viewer');
      await expect(db.exec(synthetic)).rejects.toThrow(/does not match the original/);
      await db.exec('rollback');
      expect(await trigger(db)).toEqual([]);
    } finally {
      await db.close();
    }
  }, 20_000);

  it('fails closed for a changed function or missing proof', async () => {
    const db = await database();
    try {
      await db.exec(
        "create or replace function api_private.entity_email_grant_guard() returns event_trigger language plpgsql set search_path='' as $$ begin return; end; $$",
      );
      await expect(db.exec(synthetic)).rejects.toThrow(/does not match the original/);
      await db.exec('rollback');
      expect(await trigger(db)).toEqual([]);
    } finally {
      await db.close();
    }
    const another = await database();
    try {
      await another.exec('delete from qg_ci_local_cron_proof');
      await expect(another.exec(synthetic)).rejects.toThrow(/Invalid local email guard proof/);
      await another.exec('rollback');
      expect(await trigger(another)).toEqual([]);
    } finally {
      await another.close();
    }
  }, 20_000);
});
