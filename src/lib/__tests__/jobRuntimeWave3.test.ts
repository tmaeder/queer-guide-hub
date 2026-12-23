/**
 * Event-driven wave 3 (99991798032609), run against PGlite: seven frequent
 * automations get a job_body_* guard, so job_enqueue_automation writes no job
 * (and no run row) while there is no due work, and runs anyway once an hour
 * (15 minutes for the DAG stepper).
 *
 * Tables carry only the columns the guards read.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const mig = (name: string) => readFileSync(resolve(ROOT, 'supabase/migrations', name), 'utf8');

const GUARDED: [string, string][] = [
  ['redirect_webhooks_dispatch', 'redirect-webhooks-dispatch'],
  ['redirect_domain_provisioner', 'redirect-domain-provisioner'],
  ['redirect_domain_instruction_mail', 'redirect-domain-instruction-mail'],
  ['redirect_access_notifications', 'redirect-access-notifications'],
  ['push_realtime', 'push-dispatcher'],
  ['workflow_dispatcher_1min', 'workflow-dispatcher'],
  ['event_description_pending', 'event-description-cleanup'],
];

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const enqueue = async (slug: string) =>
  (await one(`select public.job_enqueue_automation($1) id`, [slug])).id;
const runsOf = async (slug: string) =>
  Number(
    (
      await one(
        `select count(*)::int n from public.admin_automation_runs where automation_slug = $1`,
        [slug],
      )
    ).n,
  );
/** Close open jobs and pretend they ran `mins` minutes ago. */
const settle = (mins = 0) =>
  db.query(
    `update public.runtime_jobs set status = 'succeeded', finished_at = now(),
            created_at = now() - make_interval(mins => $1)`,
    [mins],
  );

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(resolve(__dirname, 'fixtures/jobRuntimeStubs.sql'), 'utf8'));
  await db.exec(mig('99991797004762_job_runtime.sql'));
  await db.exec(mig('99991797014286_job_runtime_prideplaces_continue.sql'));
  await db.exec(`
    alter table public.admin_automations add column if not exists updated_at timestamptz;
    create table public.redirect_webhook_deliveries (state text, next_attempt_at timestamptz, lease_until timestamptz);
    create table public.redirect_domain_jobs (state text, next_attempt_at timestamptz, lease_until timestamptz);
    create table public.redirect_domain_instruction_mail (state text, next_attempt_at timestamptz, lease_until timestamptz);
    create table public.redirect_access_mail (state text, next_attempt_at timestamptz, lease_until timestamptz);
    create table public.dm_push_queue (processed_at timestamptz);
    create table public.reservations (start_at timestamptz, status text);
    create schema if not exists pgmq;
    create table pgmq.q_pipeline_steps (msg_id bigint, vt timestamptz);
    create schema if not exists api_private;
    create table api_private.event_description_jobs (state text, stage text, available_at timestamptz);
  `);
  for (const [slug, fn] of GUARDED) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '*/5 * * * *', jsonb_build_object('type','cron','job',
         jsonb_build_object('kind','invoke_function','function',$2::text,'body','{"kind":"realtime"}'::jsonb)))`,
      [slug, fn],
    );
  }
  const m = mig('99991798032609_job_body_guards_redirect_push.sql');
  await db.exec(m);
  await db.exec(m); // idempotent
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('wave 3 guards', () => {
  it('every guarded automation carries its body_fn', async () => {
    for (const [slug] of GUARDED) {
      const a = await one(
        `select action->'job'->>'body_fn' fn from public.admin_automations where slug = $1`,
        [slug],
      );
      expect(a.fn).toMatch(/^job_body_/);
    }
  });

  it('runs once when it has never run (the fallback), then not while idle', async () => {
    for (const [slug] of GUARDED) expect(await enqueue(slug)).not.toBeNull();
    await settle(0);
    for (const [slug] of GUARDED) {
      const before = await runsOf(slug);
      expect(await enqueue(slug)).toBeNull();
      expect(await runsOf(slug)).toBe(before); // no run row either
    }
  });

  it('each one wakes on its own due work, and on nothing else', async () => {
    const cases: [string, string][] = [
      [
        'redirect_webhooks_dispatch',
        `insert into public.redirect_webhook_deliveries values ('retry', now() - interval '1 second', null)`,
      ],
      [
        'redirect_domain_provisioner',
        `insert into public.redirect_domain_jobs values ('leased', null, now() - interval '1 second')`,
      ],
      [
        'redirect_domain_instruction_mail',
        `insert into public.redirect_domain_instruction_mail values ('queued', now(), null)`,
      ],
      [
        'redirect_access_notifications',
        `insert into public.redirect_access_mail values ('queued', now(), null)`,
      ],
      ['push_realtime', `insert into public.dm_push_queue values (null)`],
      [
        'workflow_dispatcher_1min',
        `insert into pgmq.q_pipeline_steps values (1, now() - interval '1 second')`,
      ],
      [
        'event_description_pending',
        `insert into api_private.event_description_jobs values ('pending', 'pending', now())`,
      ],
    ];
    for (const [slug, insert] of cases) {
      await db.exec(insert);
      for (const [other] of GUARDED) {
        const id = await enqueue(other);
        if (other === slug) expect(id, slug).not.toBeNull();
        else expect(id, `${other} woke on ${slug}'s work`).toBeNull();
      }
      await settle(0);
      await db.exec(`truncate public.redirect_webhook_deliveries, public.redirect_domain_jobs,
        public.redirect_domain_instruction_mail, public.redirect_access_mail, public.dm_push_queue,
        public.reservations, pgmq.q_pipeline_steps, api_private.event_description_jobs`);
    }
  });

  it('work that is not due yet does not wake it', async () => {
    await db.exec(
      `insert into public.redirect_webhook_deliveries values ('retry', now() + interval '1 hour', null)`,
    );
    await db.exec(`insert into pgmq.q_pipeline_steps values (2, now() + interval '30 seconds')`);
    await db.exec(
      `insert into public.reservations values (now() + interval '2 hours', 'confirmed')`,
    );
    expect(await enqueue('redirect_webhooks_dispatch')).toBeNull();
    expect(await enqueue('workflow_dispatcher_1min')).toBeNull();
    expect(await enqueue('push_realtime')).toBeNull();
    await db.exec(`update public.reservations set start_at = now() + interval '30 minutes'`);
    expect(await enqueue('push_realtime')).not.toBeNull();
    await settle(0);
    await db.exec(
      `truncate public.redirect_webhook_deliveries, pgmq.q_pipeline_steps, public.reservations`,
    );
  });

  it('the fallback: the dispatcher after 15 minutes, the others after an hour', async () => {
    await settle(20);
    expect(await enqueue('workflow_dispatcher_1min')).not.toBeNull();
    expect(await enqueue('redirect_webhooks_dispatch')).toBeNull();
    await settle(61);
    expect(await enqueue('redirect_webhooks_dispatch')).not.toBeNull();
  });

  it('a disabled automation is still not enqueued, guard or not', async () => {
    await settle(120);
    await db.query(
      `update public.admin_automations set enabled = false where slug = 'push_realtime'`,
    );
    expect(await enqueue('push_realtime')).toBeNull();
  });
});
