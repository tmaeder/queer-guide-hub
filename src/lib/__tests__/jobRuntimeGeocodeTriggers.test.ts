/**
 * Venue and event geocoding triggers on the job runtime (99991797069129), run
 * against PGlite on top of the runtime (99991797004762), with the production
 * trigger definitions on stub tables.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797069129_job_runtime_geocode_triggers.sql',
);

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const jobsFor = async (key: string) =>
  (await db.query(`select * from public.runtime_jobs where dedupe_key = $1`, [key])).rows as Row[];

const V1 = '11111111-1111-1111-1111-111111111111';
const V2 = '22222222-2222-2222-2222-222222222222';
const E1 = '33333333-3333-3333-3333-333333333333';

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(`
    create table public.venues (id uuid primary key, city_id uuid, duplicate_of_id uuid,
      latitude numeric, longitude numeric, address text);
    create table public.events (id uuid primary key, city_id uuid, duplicate_of_id uuid,
      latitude numeric, longitude numeric, venue_id uuid);
    create function public.notify_venue_geocode() returns trigger language plpgsql as $$ begin return new; end $$;
    create function public.notify_event_geocode() returns trigger language plpgsql as $$ begin return new; end $$;
    CREATE TRIGGER trg_venue_geocode AFTER INSERT OR UPDATE OF latitude, longitude, address ON public.venues
      FOR EACH ROW WHEN (((new.city_id IS NULL) AND (new.duplicate_of_id IS NULL))) EXECUTE FUNCTION notify_venue_geocode();
    CREATE TRIGGER trg_event_geocode AFTER INSERT OR UPDATE OF latitude, longitude, venue_id ON public.events
      FOR EACH ROW WHEN (((new.city_id IS NULL) AND (new.duplicate_of_id IS NULL))) EXECUTE FUNCTION notify_event_geocode();
  `);
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('geocoding triggers on the job runtime', () => {
  it('queues one single-record job for a venue with an address and no city', async () => {
    await db.query(`insert into public.venues (id, address) values ($1, '1 Main St')`, [V1]);
    const jobs = await jobsFor(`geocode:venue:${V1}`);
    expect(jobs).toHaveLength(1);
    const p = jobs[0].payload as Record<string, Record<string, unknown> | string | number>;
    expect(p.function).toBe('backfill-venue-cities');
    expect(p.body).toEqual({ venue_id: V1 });
    expect(p.timeout_ms).toBe(60000);
    expect(jobs[0].priority).toBe(200);
    expect(jobs[0].max_attempts).toBe(1);
  });

  it('does not queue the same row twice while its job is open', async () => {
    await db.query(`update public.venues set address = '2 Main St' where id = $1`, [V1]);
    expect(await jobsFor(`geocode:venue:${V1}`)).toHaveLength(1);
  });

  it('queues again once the earlier job has finished', async () => {
    await db.query(`update public.runtime_jobs set status = 'succeeded', finished_at = now()`);
    await db.query(`update public.venues set latitude = 47.37, longitude = 8.54 where id = $1`, [
      V1,
    ]);
    expect(await jobsFor(`geocode:venue:${V1}`)).toHaveLength(2);
  });

  it('skips a venue with nothing to geocode, or with a city already', async () => {
    await db.query(`insert into public.venues (id) values ($1)`, [V2]);
    expect(await jobsFor(`geocode:venue:${V2}`)).toHaveLength(0);
    const city = '44444444-4444-4444-4444-444444444444';
    await db.query(`update public.venues set city_id = $1, address = 'x' where id = $2`, [
      city,
      V2,
    ]);
    expect(await jobsFor(`geocode:venue:${V2}`)).toHaveLength(0);
  });

  it('queues an event with a venue and no city', async () => {
    await db.query(`insert into public.events (id, venue_id) values ($1, $2)`, [E1, V1]);
    const jobs = await jobsFor(`geocode:event:${E1}`);
    expect(jobs).toHaveLength(1);
    expect((jobs[0].payload as Record<string, unknown>).body).toEqual({ event_id: E1 });
  });

  it('refuses any other kind', async () => {
    await expect(one(`select public.job_enqueue_geocode('city', $1)`, [V1])).rejects.toThrow(
      /bad kind/,
    );
  });
});
