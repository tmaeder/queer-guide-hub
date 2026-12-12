/**
 * The entity-location worker wake on the job runtime (99991797107105), run
 * against PGlite on top of the runtime (99991797004762) with the production
 * trigger definitions on stub tables.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797107105_job_runtime_location_wake.sql');

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const jobs = async () =>
  (
    await db.query(
      `select * from public.runtime_jobs where dedupe_key = 'automation:entity_location_completion' order by id`,
    )
  ).rows as Row[];
const runs = async () =>
  (
    await db.query(
      `select * from public.admin_automation_runs where automation_slug = 'entity_location_completion' order by id`,
    )
  ).rows as Row[];
// Free the lease's dispatch slot, as if the last wake was over a minute ago.
const freeLease = () =>
  db.query(
    `update public.entity_location_worker_lease set until_at = now() - interval '1 second', dispatched_at = now() - interval '2 minutes'`,
  );
const closeJobs = () =>
  db.query(
    `update public.runtime_jobs set status = 'succeeded', finished_at = now() where status in ('queued','running')`,
  );
const insertJob = () =>
  db.query(`insert into public.entity_location_jobs (status) values ('pending')`);

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(`
    create table public.entity_location_worker_lease (id boolean primary key, until_at timestamptz,
      dispatched_at timestamptz, claimed_at timestamptz);
    insert into public.entity_location_worker_lease values (true, now() - interval '1 hour', now() - interval '1 hour', null);
    create table public.entity_location_jobs (id bigserial primary key, status text, fingerprint text);
    create function public.wake_entity_location_worker() returns trigger language plpgsql as $$ begin return null; end $$;
    CREATE TRIGGER wake_location_worker AFTER INSERT ON public.entity_location_jobs
      FOR EACH STATEMENT EXECUTE FUNCTION wake_entity_location_worker();
    CREATE TRIGGER wake_reopened_location_worker AFTER UPDATE OF fingerprint, status ON public.entity_location_jobs
      FOR EACH ROW WHEN (((new.status = 'pending'::text) AND ((old.status IS DISTINCT FROM new.status)
        OR (old.fingerprint IS DISTINCT FROM new.fingerprint)))) EXECUTE FUNCTION wake_entity_location_worker();
    insert into public.admin_automations (slug, name, enabled, schedule, action) values (
      'entity_location_completion', 'entity_location_completion', true, '*/5 * * * *',
      '{"type":"cron","command":"select public.job_enqueue_automation(''entity_location_completion'')",
        "job":{"kind":"invoke_function","function":"complete-entity-location","body":{},"timeout_ms":55000}}');
  `);
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('entity-location worker wake on the job runtime', () => {
  it('a new location job enqueues one run of the automation', async () => {
    await insertJob();
    const j = await jobs();
    expect(j).toHaveLength(1);
    expect(j[0].payload).toEqual({
      function: 'complete-entity-location',
      body: {},
      timeout_ms: 55000,
    });
    const r = await runs();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('running');
    expect(j[0].automation_run_id).toBe(r[0].id);
  });

  it('takes the lease dispatch slot, so a second wake within a minute does nothing', async () => {
    await closeJobs();
    await insertJob();
    expect(await jobs()).toHaveLength(1);
    expect(await runs()).toHaveLength(1);
  });

  it('a wake while a run is open neither queues nor records a skipped run', async () => {
    await db.query(`update public.runtime_jobs set status = 'queued', finished_at = null`);
    await freeLease();
    await insertJob();
    expect(await jobs()).toHaveLength(1);
    expect(await runs()).toHaveLength(1);
  });

  it('a reopened job wakes the worker once the earlier run has finished', async () => {
    await closeJobs();
    await freeLease();
    await db.query(
      `update public.entity_location_jobs set status = 'pending', fingerprint = 'changed' where id = 1`,
    );
    expect(await jobs()).toHaveLength(2);
    expect(await runs()).toHaveLength(2);
  });

  it('does not wake while the worker holds the lease', async () => {
    await closeJobs();
    await db.query(
      `update public.entity_location_worker_lease set until_at = now() + interval '1 minute', dispatched_at = now() - interval '2 minutes'`,
    );
    await insertJob();
    expect(await jobs()).toHaveLength(2);
  });

  it('a disabled registry row stops the wake', async () => {
    await freeLease();
    await db.query(
      `update public.admin_automations set enabled = false where slug = 'entity_location_completion'`,
    );
    await insertJob();
    expect(await jobs()).toHaveLength(2);
    await db.query(
      `update public.admin_automations set enabled = true where slug = 'entity_location_completion'`,
    );
  });

  it('a reverted row (no action.job) skips the wake instead of failing the write', async () => {
    await closeJobs();
    await freeLease();
    const before = (await jobs()).length;
    await db.query(
      `update public.admin_automations set action = action - 'job' where slug = 'entity_location_completion'`,
    );
    await insertJob();
    expect(await jobs()).toHaveLength(before);
  });

  it('a database with no registry row still accepts location jobs', async () => {
    await freeLease();
    const before = (await jobs()).length;
    await db.query(`delete from public.admin_automations where slug = 'entity_location_completion'`);
    await insertJob();
    expect(await jobs()).toHaveLength(before);
  });

  it('no longer posts through pg_net', async () => {
    const d = await one(
      `select pg_get_functiondef('public.wake_entity_location_worker()'::regprocedure) d`,
    );
    expect(d.d).not.toMatch(/net\.http_post/);
  });
});
