/**
 * welcome_email_dispatch on the job runtime (99991797094289), run verbatim
 * against PGlite on top of the runtime (99991797004762) and its body_fn
 * support (99991797014286).
 *
 * The cron called run_welcome_email_dispatch(), which posted once per due
 * user. The migration moves the loop into send-welcome-email's batch mode,
 * so these cases pin the three things the SQL side still owns: the due list
 * must select exactly what the helper selected, a quiet firing must enqueue
 * nothing, and the adoption must refuse a helper that has drifted.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const BODY_FN = resolve(
  ROOT,
  'supabase/migrations/99991797014286_job_runtime_prideplaces_continue.sql',
);
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797094289_job_runtime_welcome_email.sql');

// The production helper, as pg_get_functiondef returned it on 2026-12-12.
const HELPER = `
CREATE OR REPLACE FUNCTION public.run_welcome_email_dispatch()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; dispatched int := 0;
BEGIN
  FOR r IN
    SELECT p.user_id FROM public.profiles p JOIN auth.users u ON u.id = p.user_id
    WHERE p.welcome_email_sent_at IS NULL
      AND u.email_confirmed_at IS NOT NULL
    ORDER BY u.created_at
    LIMIT 20
  LOOP
    PERFORM net.http_post(
      url := 'https://x.supabase.co/functions/v1/send-welcome-email',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('user_id', r.user_id),
      timeout_milliseconds := 30000);
    dispatched := dispatched + 1;
  END LOOP;
  RETURN jsonb_build_object('dispatched', dispatched);
END;
$function$;`;

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const all = async (q: string, p: unknown[] = []) => (await db.query(q, p)).rows as Row[];

async function load(extra = '') {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(readFileSync(BODY_FN, 'utf8'));
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key, email_confirmed_at timestamptz, created_at timestamptz not null);
    create table if not exists public.profiles (
      user_id uuid primary key, email text, welcome_email_sent_at timestamptz);
    do $r$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end $r$;
    ${HELPER}
    ${extra}
    insert into public.admin_automations (slug, name, enabled, schedule, action)
    values ('welcome_email_dispatch', 'Welcome email dispatch', true, '*/15 * * * *',
            '{"fn":"run_welcome_email_dispatch","type":"rpc","jobname":"welcome_email_dispatch"}');
    select cron.schedule('welcome_email_dispatch', '*/15 * * * *', 'SELECT public.run_welcome_email_dispatch()');
  `);
}

async function addUser(n: number, confirmed: boolean, sent: boolean) {
  const id = `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  await db.query(
    `insert into auth.users values ($1, case when $2 then now() end, now() - ($3 || ' minutes')::interval)`,
    [id, confirmed, 1000 - n],
  );
  await db.query(`insert into public.profiles values ($1, $2, case when $3 then now() end)`, [
    id,
    `u${n}@example.test`,
    sent,
  ]);
  return id;
}

describe('welcome email on the job runtime', () => {
  beforeAll(async () => {
    await load();
    const sql = readFileSync(MIGRATION, 'utf8');
    await db.exec(sql);
    await db.exec(sql); // idempotent
  }, 30000);
  afterAll(async () => {
    await db.close();
  });

  it('adopts the automation and repoints the cron', async () => {
    const a = await one(
      `select action from public.admin_automations where slug = 'welcome_email_dispatch'`,
    );
    const action = a.action as {
      job: { function: string; body: unknown; body_fn: string };
      legacy_command: string;
    };
    expect(action.job.function).toBe('send-welcome-email');
    expect(action.job.body).toEqual({ batch: 20 });
    expect(action.job.body_fn).toBe('job_body_welcome_email');
    expect(action.legacy_command).toContain('run_welcome_email_dispatch');
    const cron = await one(`select command from cron.job where jobname = 'welcome_email_dispatch'`);
    expect(cron.command).toBe(`select public.job_enqueue_automation('welcome_email_dispatch')`);
  });

  it('enqueues nothing while nobody is due', async () => {
    await addUser(1, false, false); // unconfirmed
    await addUser(2, true, true); // already welcomed
    expect(await one(`select public.job_body_welcome_email() b`)).toEqual({ b: null });
    await one(`select public.job_enqueue_automation('welcome_email_dispatch')`);
    expect(await all(`select id from public.runtime_jobs`)).toHaveLength(0);
  });

  it('selects the same users as the helper, oldest first', async () => {
    const u3 = await addUser(3, true, false);
    const u4 = await addUser(4, true, false);
    const due = await all(`select user_id from public.welcome_email_due(20)`);
    // addUser(n) is created (1000 - n) minutes ago, so a lower n is older.
    expect(due.map((r) => r.user_id)).toEqual([u3, u4]);
    expect(await all(`select user_id from public.welcome_email_due(1)`)).toHaveLength(1);
  });

  it('enqueues one batch job once someone is due', async () => {
    await one(`select public.job_enqueue_automation('welcome_email_dispatch')`);
    const jobs = await all(`select payload from public.runtime_jobs`);
    expect(jobs).toHaveLength(1);
    const payload = jobs[0].payload as { function: string; body: unknown };
    expect(payload.function).toBe('send-welcome-email');
    expect(payload.body).toEqual({ batch: 20 });
  });

  it('keeps the due list away from anon and authenticated', async () => {
    const r = await one(`
      select has_function_privilege('anon', 'public.welcome_email_due(integer)', 'EXECUTE') a,
             has_function_privilege('authenticated', 'public.welcome_email_due(integer)', 'EXECUTE') b`);
    expect(r).toEqual({ a: false, b: false });
  });
});

describe('a drifted helper is not adopted', () => {
  beforeAll(async () => {
    // Same helper with a different batch size: the selection no longer matches.
    await load(HELPER.replace('LIMIT 20', 'LIMIT 50'));
    await db.exec(readFileSync(MIGRATION, 'utf8'));
  }, 30000);
  afterAll(async () => {
    await db.close();
  });

  it('leaves the cron and the registry row as they were', async () => {
    const a = await one(
      `select action from public.admin_automations where slug = 'welcome_email_dispatch'`,
    );
    expect((a.action as Record<string, unknown>).job).toBeUndefined();
    const cron = await one(`select command from cron.job where jobname = 'welcome_email_dispatch'`);
    expect(cron.command).toBe('SELECT public.run_welcome_email_dispatch()');
  });
});
