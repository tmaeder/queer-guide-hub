/**
 * job_claim ages waiting jobs (99991797169394_job_claim_aging).
 *
 * Runs the job runtime migration and the aging patch verbatim against PGlite,
 * then claims from a queue shaped like prod on 2026-12-13: a steady stream of
 * fresh priority-10/100 jobs and long-waiting priority-150/200 jobs that the
 * strict (priority, id) order never reached.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const AGING = resolve(ROOT, 'supabase/migrations/99991797169394_job_claim_aging.sql');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');

let db: PGlite;

async function addJob(fn: string, priority: number, waitedMinutes: number): Promise<number> {
  const r = await db.query<{ id: number }>(
    `insert into public.runtime_jobs (kind, payload, priority, run_after)
     values ('invoke_function', jsonb_build_object('function', $1::text), $2::smallint,
             now() - make_interval(mins => $3::integer))
     returning id`,
    [fn, priority, waitedMinutes],
  );
  return Number(r.rows[0].id);
}

async function claim(limit: number): Promise<string[]> {
  const r = await db.query<{ payload: { function: string } }>(
    `select payload from public.job_claim('w', $1, 100)`,
    [limit],
  );
  return r.rows.map((row) => row.payload.function);
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(readFileSync(AGING, 'utf8'));
});

afterAll(async () => {
  await db.close();
});

describe('job_claim aging', () => {
  it('claims a long-starved low-priority job ahead of fresh normal work', async () => {
    await db.exec(`delete from public.runtime_jobs`);
    await addJob('geocode-old', 200, 300); // waited 5 h
    await addJob('translate-old', 150, 120); // waited 2 h
    for (let i = 0; i < 6; i++) await addJob('routine-fresh', 100, 0);

    const claimed = await claim(2);
    expect(claimed.sort()).toEqual(['geocode-old', 'translate-old']);
  });

  it('keeps priority 10 ahead of any aged job', async () => {
    await db.exec(`delete from public.runtime_jobs`);
    await addJob('geocode-ancient', 200, 10_000);
    await addJob('dispatcher', 10, 0);

    expect(await claim(1)).toEqual(['dispatcher']);
    expect(await claim(1)).toEqual(['geocode-ancient']);
  });

  it('leaves the order unchanged when nothing has waited', async () => {
    await db.exec(`delete from public.runtime_jobs`);
    await addJob('low', 200, 0);
    await addJob('normal', 100, 0);
    await addJob('scanner', 10, 0);

    expect(await claim(3)).toEqual(['scanner', 'normal', 'low']);
  });

  it('a recently due low-priority job still waits behind fresh normal work', async () => {
    await db.exec(`delete from public.runtime_jobs`);
    await addJob('geocode-recent', 200, 30); // effective 170
    await addJob('routine-fresh', 100, 0);

    expect(await claim(1)).toEqual(['routine-fresh']);
  });

  it('is a no-op on re-run', async () => {
    await db.exec(readFileSync(AGING, 'utf8'));
    const def = await db.query<{ d: string }>(
      `select pg_get_functiondef('public.job_claim(text,integer,integer)'::regprocedure) d`,
    );
    expect(def.rows[0].d.split('least(priority, 11)').length - 1).toBe(1);
  });
});
