/**
 * Out x Out catalogue sync on the job runtime (99991797067951), run verbatim
 * against PGlite on top of the runtime itself (99991797004762).
 *
 * outxout_tick decided whether a sync run was due and posted it through
 * pg_net. The decision is now outxout_due_run; two body functions hand its run
 * id to the runtime, and neither enqueues while any Out x Out sync job is open.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
// 99991797004764 adds job_runtime_revert_automation; 99991797014286 adds
// action.job.body_fn to job_enqueue_automation.
const REVERT = resolve(ROOT, 'supabase/migrations/99991797004764_job_runtime_event_sources.sql');
const BODY_FN = resolve(
  ROOT,
  'supabase/migrations/99991797014286_job_runtime_prideplaces_continue.sql',
);
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797067951_job_runtime_outxout_sync.sql');

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const enqueue = async (slug: string) =>
  (await one(`select public.job_enqueue_automation($1) id`, [slug])).id;
const closeOpenJobs = () =>
  db.query(
    `update public.runtime_jobs set status = 'succeeded', finished_at = now() where status in ('queued','running')`,
  );

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(readFileSync(REVERT, 'utf8'));
  await db.exec(readFileSync(BODY_FN, 'utf8'));
  // Production shape of what outxout_due_run reads and calls.
  await db.exec(`
    create table public.pipeline_runs (id uuid primary key, status text not null);
    create table public.outxout_sync_runs (
      id uuid primary key, phase text not null, scope text not null default 'catalogue',
      error text, lease_until timestamptz, created_at timestamptz not null default now());
    create table public.opened_runs (id uuid);
    create function public.outxout_open_run(p_source text, p_run uuid default null, p_scope text default 'catalogue')
      returns uuid language plpgsql as $$
      declare v uuid := gen_random_uuid();
      begin
        insert into public.pipeline_runs values (v, 'running');
        insert into public.outxout_sync_runs (id, phase) values (v, 'collect');
        insert into public.opened_runs values (v);
        return v;
      end $$;
  `);
  for (const [slug, sched, cmd] of [
    ['outxout_sync_continue', '* * * * *', 'select public.outxout_tick(false);'],
    ['outxout_weekly_sync', '0 6,7 * * 3', 'select public.outxout_tick(true);'],
  ]) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, $2, jsonb_build_object('type','cron','command',$3::text,'jobname',$1::text))`,
      [slug, sched, cmd],
    );
    await db.query(`select cron.schedule($1, $2, $3)`, [slug, sched, cmd]);
  }
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('Out x Out sync on the job runtime', () => {
  it('adopts both crons as enqueues and keeps outxout_tick as the rollback', async () => {
    for (const [slug, fn, call] of [
      ['outxout_sync_continue', 'job_body_outxout_continue', 'outxout_tick(false)'],
      ['outxout_weekly_sync', 'job_body_outxout_weekly', 'outxout_tick(true)'],
    ]) {
      const a = (await one(`select action from public.admin_automations where slug = $1`, [slug]))
        .action as Record<string, Record<string, unknown> | string>;
      const job = a.job as Record<string, unknown>;
      expect(job.function).toBe('source-outxout');
      expect(job.body_fn).toBe(fn);
      expect(job.timeout_ms).toBe(90000);
      expect(String(a.legacy_command)).toContain(call);
      const cron = await one(`select command from cron.job where jobname = $1`, [slug]);
      expect(cron.command).toBe(`select public.job_enqueue_automation('${slug}')`);
    }
  });

  it('enqueues nothing while no sync run is live', async () => {
    expect(await enqueue('outxout_sync_continue')).toBeNull();
    expect(Number((await one(`select count(*) n from public.runtime_jobs`)).n)).toBe(0);
  });

  it('posts a live run with a free lease, and only once across both automations', async () => {
    const run = '11111111-1111-1111-1111-111111111111';
    await db.query(`insert into public.pipeline_runs values ($1, 'running')`, [run]);
    await db.query(`insert into public.outxout_sync_runs (id, phase) values ($1, 'process')`, [
      run,
    ]);

    const id = await enqueue('outxout_sync_continue');
    expect(id).not.toBeNull();
    const job = await one(`select payload from public.runtime_jobs where id = $1`, [id]);
    expect((job.payload as Record<string, Record<string, unknown>>).body.run_id).toBe(run);

    expect(await enqueue('outxout_weekly_sync')).toBeNull();
    expect(await enqueue('outxout_sync_continue')).toBeNull();
    expect(Number((await one(`select count(*) n from public.runtime_jobs`)).n)).toBe(1);
  });

  it('waits while source-outxout holds the lease', async () => {
    await closeOpenJobs();
    await db.query(`update public.outxout_sync_runs set lease_until = now() + interval '1 minute'`);
    expect(await enqueue('outxout_sync_continue')).toBeNull();
    await db.query(`update public.outxout_sync_runs set lease_until = null`);
    expect(await enqueue('outxout_sync_continue')).not.toBeNull();
  });

  it('closes a run whose pipeline run was cancelled, and opens the weekly run only after it is due', async () => {
    await closeOpenJobs();
    await db.query(`update public.pipeline_runs set status = 'cancelled'`);
    expect(await enqueue('outxout_sync_continue')).toBeNull();
    expect((await one(`select phase from public.outxout_sync_runs`)).phase).toBe('failed');
    expect(Number((await one(`select count(*) n from public.opened_runs`)).n)).toBe(0);
    // A catalogue run created since this week's due time blocks a new one; age it.
    await db.query(`update public.outxout_sync_runs set created_at = now() - interval '8 days'`);

    // The weekly run is due from Wednesday 08:00 Zurich time each week.
    const due = Boolean(
      (
        await one(`select (now() at time zone 'Europe/Zurich') >=
          date_trunc('week', now() at time zone 'Europe/Zurich') + interval '2 days 8 hours' d`)
      ).d,
    );
    const id = await enqueue('outxout_weekly_sync');
    expect(id !== null).toBe(due);
    expect(Number((await one(`select count(*) n from public.opened_runs`)).n)).toBe(due ? 1 : 0);
  });

  it('reverts to the pg_net tick', async () => {
    await closeOpenJobs();
    await db.query(`select public.job_runtime_revert_automation('outxout_sync_continue')`);
    const cron = await one(`select command from cron.job where jobname = 'outxout_sync_continue'`);
    expect(cron.command).toContain('outxout_tick(false)');
  });
});
