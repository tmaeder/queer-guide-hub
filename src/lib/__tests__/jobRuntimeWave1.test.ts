/**
 * Event-driven wave 1 (docs/plans/event-driven-wave-1.md), run against PGlite:
 *   99991798029207  email ticks enqueue only when there is work
 *   99991798029210  cms-scheduled-publish retired
 *   99991798029214  job_claim leaves a disabled automation's queued job unrun
 *
 * The email guard reads email tables that the stubs do not have, so minimal
 * tables with the columns the guard uses are created here; the candidate
 * functions are stubbed to read a flag table, so a case can say "this
 * dispatcher has work" without rebuilding the email platform.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const mig = (name: string) => readFileSync(resolve(ROOT, 'supabase/migrations', name), 'utf8');
const STUBS = readFileSync(resolve(__dirname, 'fixtures/jobRuntimeStubs.sql'), 'utf8');

const SLUGS = [
  'email_group_mentions',
  'email_journey_dispatch',
  'email_operations',
  'email_outbox_dispatch',
  'email_trip_invitations',
];

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const tick = async () => (await one(`select public.run_email_dispatch_tick() r`)).r as Row;
/**
 * Slugs that got a NEW job from one tick. The tick's own `queued` list also
 * names a slug whose insert the open-job dedupe key turned away, so the job
 * rows are what is counted.
 */
const tickNew = async (): Promise<string[]> => {
  const count = async () =>
    (
      await db.query(
        `select split_part(dedupe_key, ':', 2) slug, count(*)::int n from public.runtime_jobs
          where dedupe_key like 'email_tick:%' group by 1`,
      )
    ).rows as { slug: string; n: number }[];
  const before = new Map((await count()).map((r) => [r.slug, r.n]));
  await tick();
  return (await count())
    .filter((r) => r.n > (before.get(r.slug) ?? 0))
    .map((r) => r.slug)
    .sort();
};
const jobsFor = async (slug: string) =>
  (
    await db.query(`select * from public.runtime_jobs where dedupe_key = $1 order by id`, [
      `email_tick:${slug}`,
    ])
  ).rows as Row[];
const finishAll = async () => {
  await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
  const claimed = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
  for (const j of claimed) {
    await db.query(
      `select public.job_finish($1, 'w', 'succeeded', '{"http_status":200}'::jsonb, null)`,
      [j.id],
    );
  }
  return claimed.length;
};
/** Age every email tick job, so the hourly fallback is not what enqueues. */
const ageJobs = (minutes: number) =>
  db.query(
    `update public.runtime_jobs set created_at = now() - make_interval(mins => $1) where dedupe_key like 'email_tick:%'`,
    [minutes],
  );

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(STUBS);
  await db.exec(mig('99991797004762_job_runtime.sql'));
  await db.exec(`
    create table public.email_outbox (id uuid primary key default gen_random_uuid(), status text,
      attempts int default 0, available_at timestamptz default now(), expires_at timestamptz,
      leased_until timestamptz);
    create table public.email_journeys (id uuid primary key, status text);
    create table public.email_journey_versions (journey_id uuid, version int, activated_at timestamptz,
      deactivated_at timestamptz, trigger_event text, trigger_state text, reentry text);
    create table public.email_lifecycle_events (id uuid primary key, user_id uuid, source_id uuid,
      event_type text, state text, occurred_at timestamptz);
    create table public.email_journey_runs (journey_id uuid, enrollment_key text, due_at timestamptz,
      status text, leased_until timestamptz);
    create table public.email_campaign_audiences (status text);
    create table public.email_experiments (status text);
    create table public.has_work (slug text primary key);
    create function public.email_journey_source_current(uuid) returns boolean language sql as $$ select true $$;
    create function public.email_group_mention_candidates(int) returns table(source_id uuid) language sql as
      $$ select gen_random_uuid() where exists (select 1 from public.has_work where slug = 'email_group_mentions') $$;
    create function public.email_trip_invitation_candidates(int) returns table(source_id uuid) language sql as
      $$ select gen_random_uuid() where exists (select 1 from public.has_work where slug = 'email_trip_invitations') $$;
    create function public.email_notice_candidates(int) returns table(id uuid) language sql as
      $$ select gen_random_uuid() where exists (select 1 from public.has_work where slug = 'email_operations') $$;
  `);
  for (const slug of SLUGS) {
    await db.query(
      `create function public.run_${slug}() returns void language sql as $$ select 1 $$`,
    );
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '* * * * *', jsonb_build_object('type','rpc','fn','run_' || $1::text,'dispatched_by','email_dispatch_tick'))`,
      [slug],
    );
  }
  await db.exec(mig('99991797107108_job_runtime_email_ticks.sql'));
  const guard = mig('99991798029207_email_tick_due_guard.sql');
  await db.exec(guard);
  await db.exec(guard); // idempotent

  // cms-scheduled-publish as production has it: a registry row and a cron job.
  await db.exec(`
    alter table public.admin_automations
      add column if not exists description text,
      add column if not exists updated_at timestamptz;
    insert into public.admin_automations (slug, name, enabled, schedule, action)
      values ('cms_scheduled_publish', 'cms', true, '* * * * *', '{"type":"cron"}');
    select cron.schedule('cms-scheduled-publish', '* * * * *', 'SELECT public.cms_run_scheduled_publish();');
  `);
  const cms = mig('99991798029210_cms_scheduled_publish_retire.sql');
  await db.exec(cms);
  await db.exec(cms);

  const claim = mig('99991798029214_job_claim_skip_disabled_automations.sql');
  await db.exec(claim);
  await db.exec(claim);
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('email ticks enqueue only when there is work', () => {
  it('first tick runs every dispatcher (no job yet: the fallback is due)', async () => {
    expect(await tickNew()).toEqual(SLUGS);
    expect(await finishAll()).toBe(5);
  });

  it('a quiet minute enqueues nothing and reports the dispatchers idle', async () => {
    const before = await tickNew();
    expect(before).toEqual([]);
    expect(((await tick()).idle as string[]).sort()).toEqual(SLUGS);
  });

  it('a due outbox row wakes only the outbox dispatcher', async () => {
    await db.query(`insert into public.email_outbox (status) values ('queued')`);
    expect(await tickNew()).toEqual(['email_outbox_dispatch']);
  });

  it('a duplicate event (second tick, same row) does not enqueue a second job', async () => {
    await tick();
    const open = (await jobsFor('email_outbox_dispatch')).filter((j) => j.status === 'queued');
    expect(open).toHaveLength(1);
  });

  it('work arriving while the job runs is picked up by the next tick, not lost', async () => {
    await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
    const [running] = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
    expect(running.dedupe_key).toBe('email_tick:email_outbox_dispatch');
    // The run started; a second row lands now. The open job blocks a duplicate.
    await db.query(`insert into public.email_outbox (status) values ('queued')`);
    expect(await tickNew()).toEqual([]);
    // The worker finishes having sent only the first row (the second stays queued).
    await db.query(
      `select public.job_finish($1, 'w', 'succeeded', '{"http_status":200}'::jsonb, null)`,
      [running.id],
    );
    // The row is durable, so the next tick sees it as due again.
    expect(await tickNew()).toEqual(['email_outbox_dispatch']);
    await db.query(`update public.email_outbox set status = 'sent'`);
    await finishAll();
  });

  it('a future available_at is not due until its time', async () => {
    await db.query(
      `insert into public.email_outbox (status, available_at) values ('queued', now() + interval '1 hour')`,
    );
    expect(await tickNew()).toEqual([]);
    await db.query(
      `update public.email_outbox set available_at = now() - interval '1 second' where status = 'queued'`,
    );
    expect(await tickNew()).toEqual(['email_outbox_dispatch']);
    await db.query(`update public.email_outbox set status = 'sent'`);
    await finishAll();
  });

  it('each candidate-based dispatcher wakes on its own work', async () => {
    for (const slug of ['email_group_mentions', 'email_trip_invitations', 'email_operations']) {
      await db.query(`insert into public.has_work values ($1)`, [slug]);
      expect(await tickNew()).toEqual([slug]);
      await db.query(`delete from public.has_work`);
      await finishAll();
    }
  });

  it('a journey run that is due wakes the journey dispatcher', async () => {
    await db.query(
      `insert into public.email_journeys values ('00000000-0000-0000-0000-000000000001', 'active')`,
    );
    await db.query(
      `insert into public.email_journey_runs values ('00000000-0000-0000-0000-000000000001', 'k', now() - interval '1 minute', 'waiting', null)`,
    );
    expect(await tickNew()).toEqual(['email_journey_dispatch']);
    await db.query(`update public.email_journey_runs set status = 'done'`);
    await finishAll();
  });

  it('an unenrolled lifecycle event wakes it; an enrolled one does not', async () => {
    const j = '00000000-0000-0000-0000-000000000001';
    await db.query(
      `insert into public.email_journey_versions values ($1, 1, now() - interval '1 day', null, 'signup', 'done', 'once_per_account')`,
      [j],
    );
    await db.query(
      `insert into public.email_lifecycle_events values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000aa', null, 'signup', 'done', now())`,
    );
    expect(await tickNew()).toEqual(['email_journey_dispatch']);
    await db.query(
      `insert into public.email_journey_runs values ($1, '00000000-0000-0000-0000-0000000000aa', null, 'done', null)`,
      [j],
    );
    await finishAll();
    expect(await tickNew()).toEqual([]);
  });

  it('the fallback runs a quiet dispatcher after 60 minutes, operations after 15', async () => {
    await ageJobs(20);
    expect(await tickNew()).toEqual(['email_operations']);
    await finishAll();
    await ageJobs(61);
    expect(await tickNew()).toEqual(SLUGS);
    await finishAll();
  });

  it('a lost run is never sent twice: max_attempts 1 closes it partial, not requeued', async () => {
    await db.query(`insert into public.email_outbox (status) values ('queued')`);
    await tick();
    await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
    const [job] = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
    // The worker sent the mail, then died before reporting.
    await db.query(
      `update public.runtime_jobs set lease_until = now() - interval '1 second' where id = $1`,
      [job.id],
    );
    await db.query(`select * from public.job_claim('w', 0, 20)`);
    const after = await one(
      `select status, attempts, max_attempts from public.runtime_jobs where id = $1`,
      [job.id],
    );
    expect(after).toMatchObject({ status: 'partial', attempts: 1, max_attempts: 1 });
    await db.query(`update public.email_outbox set status = 'sent'`);
  });
});

describe('cms-scheduled-publish is retired', () => {
  it('removes the cron job and keeps the registry row, disabled', async () => {
    expect(
      (await one(`select count(*)::int n from cron.job where jobname = 'cms-scheduled-publish'`)).n,
    ).toBe(0);
    expect(
      await one(
        `select enabled from public.admin_automations where slug = 'cms_scheduled_publish'`,
      ),
    ).toEqual({
      enabled: false,
    });
  });
});

describe('job_claim and disabled automations', () => {
  const enqueueFor = async (slug: string) =>
    (await one(`select public.job_enqueue_automation($1) id`, [slug])).id;

  it('a job queued before the disable is closed partial and its run row with it', async () => {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ('wave1_probe', 'p', true, '* * * * *',
               '{"type":"cron","job":{"kind":"invoke_function","function":"noop-fn","body":{}}}')`,
    );
    const id = await enqueueFor('wave1_probe');
    await db.query(
      `update public.admin_automations set enabled = false where slug = 'wave1_probe'`,
    );
    const claimed = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
    expect(claimed.map((c) => c.id)).not.toContain(id);
    const job = await one(
      `select status, last_error, automation_run_id from public.runtime_jobs where id = $1`,
      [id],
    );
    expect(job.status).toBe('partial');
    expect(job.last_error).toMatch(/automation disabled/);
    const run = await one(
      `select status, summary from public.admin_automation_runs where id = $1`,
      [job.automation_run_id],
    );
    expect(run.status).toBe('partial');
    expect((run.summary as Row).skipped_disabled).toBe(true);
  });

  it('re-enabling releases exactly one job, never a backlog', async () => {
    await db.query(`update public.admin_automations set enabled = true where slug = 'wave1_probe'`);
    expect(await enqueueFor('wave1_probe')).not.toBeNull();
    // One open job per automation: a second firing records a skip, not a job.
    await enqueueFor('wave1_probe');
    const claimed = (await db.query(`select * from public.job_claim('w', 20, 20)`)).rows as Row[];
    expect(claimed.filter((c) => c.dedupe_key === 'automation:wave1_probe')).toHaveLength(1);
  });
});
