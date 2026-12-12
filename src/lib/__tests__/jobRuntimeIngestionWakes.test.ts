/**
 * Ingestion worker wakes on the job runtime (99991797098173), run against
 * PGlite: the runtime (99991797004762), then the live dispatcher definition
 * from 99991796026953, then the patch.
 *
 * The dispatcher's capacity decision is unchanged. What these pin is that its
 * wakes become one runtime job per slot, that open wakes count as workers, and
 * that two wakes can still run side by side.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const DISPATCHER = resolve(
  ROOT,
  'supabase/migrations/99991796026953_ingestion_event_news_commit_recovery.sql',
);
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797098173_job_runtime_ingestion_wakes.sql',
);

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const dispatch = async () => {
  // The dispatcher coalesces calls within 5 seconds; each case is a fresh tick.
  await db.query(
    `update api_private.ingestion_domain_dispatch_state set last_dispatched_at = null`,
  );
  return (await one(`select public.dispatch_ingestion_domain_queue() r`)).r as Record<
    string,
    unknown
  >;
};
const openWakes = async () =>
  Number(
    (
      await one(
        `select count(*) n from public.runtime_jobs where dedupe_key like 'ingestion\\_wake:%' and status in ('queued','running')`,
      )
    ).n,
  );

/** The CREATE statement for the dispatcher, exactly as 99991796026953 wrote it. */
function originalDispatcher(): string {
  const sql = readFileSync(DISPATCHER, 'utf8');
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION public.dispatch_ingestion_domain_queue');
  const bodyStart = sql.indexOf('AS $function$', start) + 'AS $function$'.length;
  const end = sql.indexOf('$function$', bodyStart) + '$function$'.length;
  return sql.slice(start, end) + ';';
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(`
    create schema api_private;
    create table public.ingestion_staging (id uuid primary key, disposition text, pipeline_run_id uuid);
    create table api_private.ingestion_domain_queue (
      staging_id uuid primary key, domain text, generation int default 1, processed_generation int default 0,
      stage_cursor int default 0, next_attempt_at timestamptz default now() - interval '1 minute',
      lease_expires_at timestamptz, lease_token uuid);
    create table api_private.ingestion_domain_controls (
      domain text primary key, parent_slug text, validation_ids uuid[], hour_start timestamptz default now() - interval '2 hours',
      claimed_in_hour int default 0, max_batches_per_hour int default 30, required_flags text[] default '{}');
    create table api_private.ingestion_domain_dispatch_state (singleton boolean primary key default true, last_dispatched_at timestamptz);
    insert into api_private.ingestion_domain_dispatch_state values (true, null);
    create function api_private.ingestion_run_is_live(uuid) returns boolean language sql as $$ select false $$;
    insert into public.admin_automations (slug, name, enabled, action) values
      ('ingestion_queue_dispatch', 'dispatch', true, '{"type":"cron","max_active_workers":"2","max_wake_requests":"2"}'),
      ('news_parent', 'news', true, '{}'), ('venue_parent', 'venue', true, '{}'), ('event_parent', 'event', true, '{}');
    insert into api_private.ingestion_domain_controls (domain, parent_slug) values
      ('news', 'news_parent'), ('venue', 'venue_parent'), ('event', 'event_parent');
    insert into public.ingestion_staging select md5(d)::uuid, 'pending', null from unnest(array['news','venue','event']) d;
    insert into api_private.ingestion_domain_queue (staging_id, domain)
      select md5(d)::uuid, d from unnest(array['news','venue','event']) d;
  `);
  await db.exec(originalDispatcher());
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('ingestion worker wakes on the job runtime', () => {
  it('no longer posts through pg_net', async () => {
    const src = String(
      (
        await one(
          `select pg_get_functiondef('public.dispatch_ingestion_domain_queue()'::regprocedure) s`,
        )
      ).s,
    );
    expect(src).not.toContain('net.http_post');
  });

  it('wakes two workers side by side, as one runtime job per slot', async () => {
    const r = await dispatch();
    expect(r.wakes_enqueued).toBe(2);
    const jobs = (
      await db.query(
        `select dedupe_key, payload, priority, max_attempts, automation_id, automation_run_id
           from public.runtime_jobs order by dedupe_key`,
      )
    ).rows as Row[];
    expect(jobs.map((j) => j.dedupe_key)).toEqual(['ingestion_wake:1', 'ingestion_wake:2']);
    for (const j of jobs) {
      const p = j.payload as Record<string, unknown>;
      expect(p.function).toBe('ingestion-domain-worker');
      expect(p.timeout_ms).toBe(120000);
      expect(j.priority).toBe(50);
      expect(j.max_attempts).toBe(1);
      // The worker finalizes the parent automation's run itself; a wake must
      // carry no run id of its own.
      expect(j.automation_id).toBeNull();
      expect(j.automation_run_id).toBeNull();
    }
  });

  it('counts open wakes as workers, so a full house wakes nobody', async () => {
    expect((await dispatch()).skipped).toBe('capacity');
    expect(await openWakes()).toBe(2);
  });

  it('refills the slot a finished wake frees, skipping a slot still open', async () => {
    await db.query(
      `update public.runtime_jobs set status = 'succeeded', finished_at = now() where dedupe_key = 'ingestion_wake:2'`,
    );
    const r = await dispatch();
    expect(r.wakes_enqueued).toBe(1);
    expect(await openWakes()).toBe(2);
  });

  it('counts a held lease as a worker even with no open wake', async () => {
    await db.query(`update public.runtime_jobs set status = 'succeeded', finished_at = now()`);
    await db.query(
      `update api_private.ingestion_domain_queue set lease_expires_at = now() + interval '1 minute' where domain = 'news'`,
    );
    const r = await dispatch();
    expect(r.wakes_enqueued).toBe(1);
  });

  it('honours max_wake_requests = 1', async () => {
    await db.query(`update public.runtime_jobs set status = 'succeeded', finished_at = now()`);
    await db.query(`update api_private.ingestion_domain_queue set lease_expires_at = null`);
    await db.query(
      `update public.admin_automations set action = action || '{"max_wake_requests":"1"}' where slug = 'ingestion_queue_dispatch'`,
    );
    expect((await dispatch()).wakes_enqueued).toBe(1);
  });

  it('wakes nobody when no domain has due work', async () => {
    await db.query(`update public.runtime_jobs set status = 'succeeded', finished_at = now()`);
    await db.query(
      `update api_private.ingestion_domain_queue set processed_generation = generation`,
    );
    expect((await dispatch()).skipped).toBe('no_due_work');
  });
});
