/**
 * Translation jobs are not starved by the job runtime
 * (99991797180224_i18n_dispatch_priority_100 + job-runner CLAIM_LIMIT).
 *
 * Measured on prod 2026-12-13: job-runner claimed 6 jobs per 30-second tick
 * (~700/h) and every invocation was full once the email ticks added ~290
 * priority-20 jobs/h. Priority-150 translation jobs then waited up to 18 h,
 * and run_i18n_translation_dispatch, which keeps at most 5 open, stopped
 * translating. Two guards:
 *   - the dispatcher enqueues at priority 100 (run verbatim on PGlite over
 *     the runtime, the original dispatcher migration and the patch);
 *   - the runner's claim limit stays above the old 6 and never exceeds
 *     job_claim's running cap.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const AGING = resolve(ROOT, 'supabase/migrations/99991797169394_job_claim_aging.sql');
const I18N = resolve(ROOT, 'supabase/migrations/99991797085499_job_runtime_i18n_targets.sql');
const PATCH = resolve(ROOT, 'supabase/migrations/99991797180224_i18n_dispatch_priority_100.sql');
const RUNNER = resolve(ROOT, 'supabase/functions/job-runner/index.ts');

let db: PGlite;
type Row = Record<string, unknown>;
const all = async (q: string, p: unknown[] = []) => (await db.query(q, p)).rows as Row[];

const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, ''))
    .join('\n');

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(readFileSync(AGING, 'utf8'));
  await db.exec(`
    create table public.i18n_translation_targets (
      id uuid primary key default gen_random_uuid(),
      table_name text not null, field text not null, locale text not null,
      batch_limit integer not null default 20, min_quality integer, priority integer not null default 100,
      enabled boolean not null default true, last_run_at timestamptz, created_at timestamptz default now(),
      last_request_id bigint, last_status integer, last_error text, last_success_at timestamptz,
      last_resolved_at timestamptz, consecutive_failures integer not null default 0);
    insert into public.i18n_translation_targets (table_name, field, locale) values
      ('news_articles','title','de'), ('news_articles','title','fr'), ('news_articles','title','ja');
    create function public.run_i18n_translation_reap() returns jsonb language sql as $$ select '{}'::jsonb $$;
    CREATE OR REPLACE FUNCTION public.i18n_dispatch_signals()
     RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
    AS $function$
      SELECT jsonb_build_object(
        'probe_ok', true,
        'unresolved', (
          SELECT count(*) FROM i18n_translation_targets WHERE last_request_id IS NOT NULL
        )
      );
    $function$;
  `);
  await db.exec(readFileSync(I18N, 'utf8'));
  // One job queued under the old dispatcher, before the patch lands.
  await db.query(`select public.run_i18n_translation_dispatch(1)`);
  const patch = readFileSync(PATCH, 'utf8');
  await db.exec(patch);
  await db.exec(patch); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('translation job priority', () => {
  it('moves a translation job queued before the patch to priority 100', async () => {
    const rows = await all(
      `select priority from public.runtime_jobs where dedupe_key like 'i18n\\_target:%'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].priority).toBe(100);
  });

  it('enqueues new translation jobs at priority 100', async () => {
    await db.query(`select public.run_i18n_translation_dispatch(3)`);
    const rows = await all(
      `select priority from public.runtime_jobs where dedupe_key like 'i18n\\_target:%'`,
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.priority).toBe(100);
  });

  it('keeps the 5-slot gate: nothing more is enqueued while the slots are full', async () => {
    expect(Number((await all(`select public.run_i18n_translation_dispatch(3) n`))[0].n)).toBe(0);
  });

  it('claims translation work ahead of priority-150 work and behind the scanners', async () => {
    await db.exec(`
      insert into public.runtime_jobs (kind, payload, priority)
      values ('invoke_function', '{"function":"backfill"}', 150),
             ('invoke_function', '{"function":"scanner"}', 10);
    `);
    const claimed = await all(`select payload->>'function' fn from public.job_claim('w', 4, 100)`);
    expect(claimed.map((r) => r.fn)).toEqual([
      'scanner',
      'translate-i18n-batch',
      'translate-i18n-batch',
      'translate-i18n-batch',
    ]);
  });
});

describe('job-runner claim limit', () => {
  const code = stripComments(readFileSync(RUNNER, 'utf8'));
  const limit = Number(/const CLAIM_LIMIT = (\d+)/.exec(code)?.[1]);
  const runtime = readFileSync(RUNTIME, 'utf8');
  const runningCap = Number(/p_max_running integer default (\d+)/i.exec(runtime)?.[1]);

  it('claims more than the 6 that left the runtime full', () => {
    expect(limit).toBeGreaterThan(6);
  });

  it('never claims more than job_claim allows to run at once', () => {
    expect(runningCap).toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(runningCap);
  });

  it('passes the limit to the claim', () => {
    expect(code).toMatch(/claimAndRun\(worker, CLAIM_LIMIT, deps\)/);
  });
});
