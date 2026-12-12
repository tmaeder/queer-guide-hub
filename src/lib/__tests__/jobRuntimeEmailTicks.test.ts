/**
 * The every-minute email dispatchers on the job runtime (99991797107108), run
 * against PGlite on top of the runtime (99991797004762) with the production
 * run bookkeeping trigger from the stubs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIGRATION = resolve(ROOT, 'supabase/migrations/99991797107108_job_runtime_email_ticks.sql');

const DISPATCHERS: [string, string, Record<string, unknown>][] = [
  ['email_group_mentions', 'send-group-notifications', { action: 'tick' }],
  ['email_journey_dispatch', 'email-journeys', { action: 'tick' }],
  ['email_operations', 'email-operations', { action: 'tick' }],
  ['email_outbox_dispatch', 'email-dispatch', {}],
  ['email_trip_invitations', 'trip-invitations', { action: 'tick' }],
];

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const tick = async () => (await one(`select public.run_email_dispatch_tick() r`)).r as Row;
const jobsFor = async (slug: string) =>
  (
    await db.query(`select * from public.runtime_jobs where dedupe_key = $1 order by id`, [
      `email_tick:${slug}`,
    ])
  ).rows as Row[];
const runsFor = async (slug: string) =>
  (
    await db.query(
      `select * from public.admin_automation_runs where automation_slug = $1 order by id`,
      [slug],
    )
  ).rows as Row[];
const automation = (slug: string) =>
  one(`select * from public.admin_automations where slug = $1`, [slug]);
// Claim every queued job and finish it with the given status.
const finishAll = async (status: 'succeeded' | 'failed' | 'partial', http = 200) => {
  await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
  const claimed = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
  for (const j of claimed) {
    await db.query(`select public.job_finish($1, 'w', $2, $3::jsonb, $4)`, [
      j.id,
      status,
      JSON.stringify({ http_status: http }),
      status === 'failed' ? `HTTP ${http}` : null,
    ]);
  }
  return claimed.length;
};

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(`
    create table public.legacy_calls (fn text);
    create function public.run_email_legacy() returns void language sql as
      $$ insert into public.legacy_calls values ('run_email_legacy') $$;
  `);
  for (const [slug] of DISPATCHERS) {
    await db.query(`create function public.run_${slug}() returns void language sql as
      $$ insert into public.legacy_calls values ('${slug}') $$`);
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '* * * * *', jsonb_build_object('type','rpc','fn','run_' || $1::text,'dispatched_by','email_dispatch_tick'))`,
      [slug],
    );
  }
  // A dispatcher the map does not know keeps its SQL path.
  await db.query(
    `insert into public.admin_automations (slug, name, enabled, schedule, action)
     values ('email_legacy', 'email_legacy', true, '* * * * *',
       '{"type":"rpc","fn":"run_email_legacy","dispatched_by":"email_dispatch_tick"}')`,
  );
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('email dispatchers on the job runtime', () => {
  it('queues one job per dispatcher, with the right function and body', async () => {
    const r = await tick();
    expect((r.queued as string[]).sort()).toEqual(DISPATCHERS.map((d) => d[0]).sort());
    for (const [slug, fn, body] of DISPATCHERS) {
      const j = await jobsFor(slug);
      expect(j).toHaveLength(1);
      expect(j[0].payload).toEqual({ function: fn, body, timeout_ms: 60000 });
      expect(j[0].priority).toBe(20);
      expect(j[0].max_attempts).toBe(1);
    }
    // None of the mapped run_email_*() functions ran; the unmapped one did.
    const calls = (await db.query(`select fn from public.legacy_calls`)).rows as Row[];
    expect(calls.map((c) => c.fn)).toEqual(['run_email_legacy']);
    expect(r.called).toEqual(['email_legacy']);
  });

  it('records no success before any job has finished', async () => {
    for (const [slug] of DISPATCHERS) expect(await runsFor(slug)).toHaveLength(0);
  });

  it('does not queue a dispatcher twice while its job is open', async () => {
    await tick();
    for (const [slug] of DISPATCHERS) expect(await jobsFor(slug)).toHaveLength(1);
  });

  it('records a sampled success once a job has succeeded, then not again within the hour', async () => {
    expect(await finishAll('succeeded')).toBe(5);
    await tick();
    await tick();
    for (const [slug] of DISPATCHERS) {
      const runs = await runsFor(slug);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('success');
    }
  });

  it('a failed job is an error run, and three in a row auto-pause that dispatcher only', async () => {
    for (let i = 0; i < 3; i++) {
      // Only email_outbox_dispatch fails; the others succeed.
      await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
      const claimed = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
      for (const j of claimed) {
        const failing = j.dedupe_key === 'email_tick:email_outbox_dispatch';
        await db.query(`select public.job_finish($1, 'w', $2, $3::jsonb, $4)`, [
          j.id,
          failing ? 'failed' : 'succeeded',
          JSON.stringify({ http_status: failing ? 500 : 200 }),
          failing ? 'HTTP 500' : null,
        ]);
      }
      await tick();
    }
    const outbox = await automation('email_outbox_dispatch');
    expect(outbox.enabled).toBe(false);
    expect(outbox.last_run_status).toBe('auto_paused');
    const errors = (await runsFor('email_outbox_dispatch')).filter((r) => r.status === 'error');
    expect(errors).toHaveLength(3);
    expect(errors[0].error).toBe('HTTP 500');
    expect((errors[0].summary as Row).http_status).toBe(500);
    const ops = await automation('email_operations');
    expect(ops.enabled).toBe(true);
    expect(ops.consecutive_failures).toBe(0);
  });

  it('a paused dispatcher is skipped', async () => {
    const r = await tick();
    expect(r.skipped).toEqual(['email_outbox_dispatch']);
  });

  it('a success after a failure resets the counter at once', async () => {
    await db.query(
      `update public.admin_automations set enabled = true, lifecycle_state = 'active', consecutive_failures = 0 where slug = 'email_outbox_dispatch'`,
    );
    await tick();
    await finishAll('failed', 503);
    await tick();
    expect((await automation('email_outbox_dispatch')).consecutive_failures).toBe(1);
    await finishAll('succeeded');
    await tick();
    const a = await automation('email_outbox_dispatch');
    expect(a.consecutive_failures).toBe(0);
    expect(a.last_run_status).toBe('success');
  });

  it('a partial (timed out) job records nothing', async () => {
    const before = (await runsFor('email_journey_dispatch')).length;
    await db.query(
      `update public.admin_automations set last_run_status = 'partial' where slug = 'email_journey_dispatch'`,
    );
    await finishAll('partial');
    await tick();
    expect(await runsFor('email_journey_dispatch')).toHaveLength(before);
  });

  it('no success is sampled when the newest finished job is older than 10 minutes', async () => {
    await finishAll('succeeded');
    await db.query(
      `update public.runtime_jobs set finished_at = now() - interval '11 minutes' where dedupe_key = 'email_tick:email_operations'`,
    );
    await db.query(
      `update public.admin_automations set last_run_status = 'partial' where slug = 'email_operations'`,
    );
    const before = (await runsFor('email_operations')).length;
    await db.query(
      `delete from public.runtime_jobs where dedupe_key = 'email_tick:email_operations' and status = 'queued'`,
    );
    await db.query(
      `update public.admin_automations set enabled = false where slug = 'email_operations'`,
    );
    await tick(); // disabled: nothing
    await db.query(
      `update public.admin_automations set enabled = true where slug = 'email_operations'`,
    );
    await tick(); // queues a new job; the newest finished one is stale
    expect(await runsFor('email_operations')).toHaveLength(before);
  });

  it('deletes its own succeeded jobs after a day, and keeps failed ones', async () => {
    await db.query(
      `update public.runtime_jobs set finished_at = now() - interval '2 days' where dedupe_key like 'email_tick:%' and status in ('succeeded','failed')`,
    );
    const failedBefore = (
      await one(
        `select count(*)::int n from public.runtime_jobs where dedupe_key like 'email_tick:%' and status = 'failed'`,
      )
    ).n as number;
    const r = await tick();
    expect(r.pruned as number).toBeGreaterThan(0);
    const left = await one(
      `select count(*) filter (where status = 'succeeded')::int ok, count(*) filter (where status = 'failed')::int bad
         from public.runtime_jobs where dedupe_key like 'email_tick:%'`,
    );
    expect(left.ok).toBe(0);
    expect(left.bad).toBe(failedBefore);
  });

  it('the tick no longer posts through pg_net', async () => {
    const d = await one(
      `select pg_get_functiondef('public.run_email_dispatch_tick()'::regprocedure) d`,
    );
    expect(d.d).not.toMatch(/net\.http_post/);
  });
});
