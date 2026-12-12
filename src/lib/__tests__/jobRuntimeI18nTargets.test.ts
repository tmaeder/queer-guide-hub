/**
 * Translation targets on the job runtime (99991797085499), run verbatim
 * against PGlite on top of the runtime itself (99991797004762).
 *
 * The dispatcher used to fire one pg_net request per target with a 30s
 * timeout. translate-i18n-batch can now run longer (it splits a batch the
 * model answers badly), so it is called through runtime jobs, which wait.
 * These cases pin what the target row must still say, because
 * i18n_dispatch_signals() and check-pipeline-health §20 read it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797085499_job_runtime_i18n_targets.sql');

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const all = async (q: string, p: unknown[] = []) => (await db.query(q, p)).rows as Row[];
const dispatch = async (slots = 3) =>
  Number((await one(`select public.run_i18n_translation_dispatch($1) n`, [slots])).n);
const target = (locale: string) =>
  one(`select * from public.i18n_translation_targets where locale = $1`, [locale]);
const jobFor = (locale: string) =>
  one(
    `select j.* from public.runtime_jobs j join public.i18n_translation_targets t
       on j.dedupe_key = 'i18n_target:' || t.id where t.locale = $1 order by j.id desc limit 1`,
    [locale],
  );

/** Claim every due job as worker w1 and report one outcome for the given target. */
async function finish(
  locale: string,
  status: string,
  httpStatus: number | null,
  error: string | null,
) {
  await all(`select * from public.job_claim('w1', 50, 50)`);
  const j = await jobFor(locale);
  await one(`select public.job_finish($1, 'w1', $2, $3::jsonb, $4)`, [
    j.id,
    status,
    httpStatus == null ? null : JSON.stringify({ http_status: httpStatus, body: {} }),
    error,
  ]);
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  // The production shape of the target table and of the two functions the
  // migration calls or patches (99991790380618 / 99991790719518).
  await db.exec(`
    create table public.i18n_translation_targets (
      id uuid primary key default gen_random_uuid(),
      table_name text not null, field text not null, locale text not null,
      batch_limit integer not null default 20, min_quality integer, priority integer not null default 100,
      enabled boolean not null default true, last_run_at timestamptz, created_at timestamptz default now(),
      last_request_id bigint, last_status integer, last_error text, last_success_at timestamptz,
      last_resolved_at timestamptz, consecutive_failures integer not null default 0);
    insert into public.i18n_translation_targets (table_name, field, locale, last_run_at) values
      ('news_articles','title','de', now() - interval '3 hours'),
      ('news_articles','title','fr', now() - interval '2 hours'),
      ('news_articles','title','ja', now() - interval '1 hour'),
      ('news_articles','title','ko', null);
    update public.i18n_translation_targets set consecutive_failures = 7 where locale = 'de';
    -- A pg_net request from before the switch, still unresolved.
    update public.i18n_translation_targets set last_request_id = 42 where locale = 'ko';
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
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('translation targets on the job runtime', () => {
  it('enqueues one job per target, oldest first, skipping a target with a pg_net request in flight', async () => {
    expect(await dispatch(3)).toBe(3);
    const jobs = await all(
      `select t.locale, j.payload, j.priority, j.max_attempts, t.last_job_id = j.id as linked
         from public.runtime_jobs j join public.i18n_translation_targets t on j.dedupe_key = 'i18n_target:' || t.id
        order by t.locale`,
    );
    expect(jobs.map((j) => j.locale)).toEqual(['de', 'fr', 'ja']);
    for (const j of jobs) {
      const p = j.payload as Record<string, unknown>;
      expect(p.function).toBe('translate-i18n-batch');
      expect(p.timeout_ms).toBe(150000);
      expect((p.body as Record<string, unknown>).field).toBe('title');
      expect(j.priority).toBe(150);
      expect(j.max_attempts).toBe(1);
      expect(j.linked).toBe(true);
    }
  });

  it('caps open translation jobs at p_slots and never re-picks a target with an open job', async () => {
    expect(await dispatch(3)).toBe(0);
    expect(await dispatch(4)).toBe(0); // only ko is free, and it still has a pg_net request
    // With ko free, 3 open jobs still fill p_slots = 3; one more slot takes ko.
    await db.query(
      `update public.i18n_translation_targets set last_request_id = null where locale = 'ko'`,
    );
    expect(await dispatch(3)).toBe(0);
    await db.query(
      `update public.i18n_translation_targets set last_request_id = 42 where locale = 'ko'`,
    );
  });

  it('counts open jobs as unresolved in the signals', async () => {
    expect(Number((await one(`select public.i18n_dispatch_signals()->>'unresolved' n`)).n)).toBe(4);
  });

  it('a succeeded job resets the failure streak and stamps the success', async () => {
    await finish('de', 'succeeded', 200, null);
    const t = await target('de');
    expect(t.consecutive_failures).toBe(0);
    expect(t.last_status).toBe(200);
    expect(t.last_success_at).not.toBeNull();
    expect(t.last_error).toBeNull();
  });

  it('a failed job counts and keeps its HTTP status, so a 4xx still reads as a contract error', async () => {
    await finish('fr', 'failed', 400, 'HTTP 400: locale must be one of …');
    const t = await target('fr');
    expect(t.consecutive_failures).toBe(1);
    expect(t.last_status).toBe(400);
    expect(String(t.last_error)).toContain('HTTP 400');
  });

  it('a partial job is recorded and never counted', async () => {
    await finish('ja', 'partial', null, 'gave up waiting');
    const t = await target('ja');
    expect(t.consecutive_failures).toBe(0);
    expect(t.last_status).toBeNull();
    expect(String(t.last_error)).toContain('not counted');
  });

  it('a late outcome for a superseded job does not overwrite the target', async () => {
    await db.query(
      `update public.i18n_translation_targets set last_job_id = -1 where locale = 'de'`,
    );
    // A fresh job for de, finished as failed while the target points elsewhere.
    await db.query(
      `update public.i18n_translation_targets set last_job_id = null where locale = 'de'`,
    );
    expect(await dispatch(5)).toBe(3); // de, fr, ja are free again; ko still waits
    await db.query(
      `update public.i18n_translation_targets set last_job_id = -1 where locale = 'de'`,
    );
    await finish('de', 'failed', 502, 'HTTP 502');
    const t = await target('de');
    expect(t.consecutive_failures).toBe(0);
    expect(t.last_status).toBeNull();
  });

  it('a disabled target is not dispatched', async () => {
    await all(`select * from public.job_claim('w1', 50, 50)`);
    for (const l of ['fr', 'ja']) {
      const j = await jobFor(l);
      await one(`select public.job_finish($1, 'w1', 'succeeded', '{"http_status":200}'::jsonb)`, [
        j.id,
      ]);
    }
    await db.query(
      `update public.i18n_translation_targets set enabled = false where locale <> 'fr'`,
    );
    await db.query(`update public.i18n_translation_targets set last_request_id = null`);
    expect(await dispatch(5)).toBe(1);
    expect((await jobFor('fr')).status).toBe('queued');
  });
});
