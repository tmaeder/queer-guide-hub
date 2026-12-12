/**
 * enqueue_workflow on the job runtime (99991797088163), run against PGlite on
 * top of the runtime (99991797004762) and the adopted cron workflow starts
 * (99991797088162), whose trigger closes the workflow_runs rows. Production
 * copies of the run context table and admin_automation_run_begin.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const BODY_FN = resolve(
  ROOT,
  'supabase/migrations/99991797014286_job_runtime_prideplaces_continue.sql',
);
const STARTS = resolve(ROOT, 'supabase/migrations/99991797088162_job_runtime_workflow_starts.sql');
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797088163_job_runtime_enqueue_workflow.sql',
);

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const start = async (name: string, payload = '{}', by = 'cron') =>
  (await one(`select public.enqueue_workflow($1, $2::jsonb, $3) id`, [name, payload, by]))
    .id as number;
const job = (id: number) => one(`select * from public.runtime_jobs where id = $1`, [id]);
const runOf = (j: Row) =>
  one(`select * from public.workflow_runs where id = $1`, [(j.payload as Row).workflow_run_id]);
// Claim the given job and finish it.
const finish = async (
  id: number,
  status: 'succeeded' | 'failed' | 'partial',
  result: unknown,
  error: string | null = null,
) => {
  await db.query(`update public.runtime_jobs set run_after = now() - interval '1 second'`);
  const claimed = (await db.query(`select * from public.job_claim('w', 50, 50)`)).rows as Row[];
  expect(claimed.map((c) => c.id)).toContain(id);
  await db.query(`select public.job_finish($1, 'w', $2, $3::jsonb, $4)`, [
    id,
    status,
    JSON.stringify(result),
    error,
  ]);
  // Put back what was claimed alongside it.
  await db.query(
    `update public.runtime_jobs set status = 'queued', locked_by = null, lease_until = null where status = 'running'`,
  );
};

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(readFileSync(BODY_FN, 'utf8'));
  await db.exec(readFileSync(STARTS, 'utf8'));
  await db.exec(`
    create schema private;
    create table private.admin_automation_run_contexts (
      backend_pid integer primary key, run_id bigint not null,
      remaining_requests integer not null default 1, created_at timestamptz not null default now());
    -- Production copy (2026-12-12) of admin_automation_run_begin.
    CREATE OR REPLACE FUNCTION public.admin_automation_run_begin(p_slug text, p_expected_requests integer)
     RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
    AS $function$
    declare v_automation_id uuid; v_run_id bigint;
    begin
      select id into v_automation_id from public.admin_automations where slug = p_slug;
      if v_automation_id is null then return null; end if;
      insert into public.admin_automation_runs (automation_id, automation_slug, status, started_at)
      values (v_automation_id, p_slug, 'running', now()) returning id into v_run_id;
      delete from private.admin_automation_run_contexts where created_at < now() - interval '15 minutes';
      insert into private.admin_automation_run_contexts (backend_pid, run_id, remaining_requests, created_at)
      values (pg_backend_pid(), v_run_id, greatest(coalesce(p_expected_requests, 1), 1), now())
      on conflict (backend_pid) do update
      set run_id = excluded.run_id, remaining_requests = excluded.remaining_requests, created_at = excluded.created_at;
      return v_run_id;
    end;
    $function$;
    insert into public.workflow_definitions (name, edge_function, default_payload, max_concurrency, timeout_seconds) values
      ('news-pipeline', 'pipeline-executor', '{"pipeline_name":"news-ingestion"}', 2, 600),
      ('marketplace-fx-sync', 'marketplace-fx-sync', null, 1, 120);
    insert into public.admin_automations (slug, name, enabled, schedule, action) values
      ('wf_news_pipeline', 'wf_news_pipeline', true, '0 * * * *',
       '{"type":"cron","command":"SELECT public.enqueue_workflow(''news-pipeline'', ''{}''::jsonb)"}');
  `);
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('workflow starts on the job runtime', () => {
  it('a start writes the workflow run and one runtime job with the same body as before', async () => {
    const id = await start('news-pipeline', '{"automated":true}');
    const j = await job(id);
    const p = j.payload as Row;
    const r = await runOf(j);
    expect(j.dedupe_key).toBe(`workflow:${r.id}`);
    expect(p.function).toBe('pipeline-executor');
    expect(p.body).toEqual({
      pipeline_name: 'news-ingestion',
      automated: true,
      workflow: 'news-pipeline',
      triggered_by: 'cron',
      workflow_run_id: r.id,
    });
    expect(p.timeout_ms).toBe(300000); // 600s capped at 300s, as before
    expect(j.max_attempts).toBe(1);
    expect(j.priority).toBe(100);
    expect(j.automation_run_id).toBeNull();
    expect(r.status).toBe('running');
    expect(r.queue_name).toBe('direct');
    expect(r.invoke_request_id).toBeNull();
    await finish(id, 'succeeded', { http_status: 200, body: { ok: true, steps: 3 } });
    const done = await runOf(await job(id));
    expect(done.status).toBe('completed');
    // 99991797088162's trigger keeps the whole runtime result.
    expect(done.output_result).toEqual({ http_status: 200, body: { ok: true, steps: 3 } });
    expect(done.completed_at).not.toBeNull();
  });

  it('keeps the concurrency limit', async () => {
    const a = await start('marketplace-fx-sync');
    expect(a).toBeGreaterThan(0);
    expect(await start('marketplace-fx-sync')).toBe(-1);
    expect(
      (
        await one(
          `select count(*)::int n from public.workflow_runs where workflow_name = 'marketplace-fx-sync'`,
        )
      ).n,
    ).toBe(1);
    await finish(a, 'failed', { http_status: 500, body: 'boom' }, 'HTTP 500');
    const r = await runOf(await job(a));
    expect(r.status).toBe('failed');
    expect(r.error_message).toBe('HTTP 500');
    // The failed run frees the slot.
    expect(await start('marketplace-fx-sync')).toBeGreaterThan(0);
  });

  it('a timed-out start is left running for the stuck-row reaper, as adopted starts are', async () => {
    const id = (
      await one(
        `select id from public.runtime_jobs where payload->>'function' = 'marketplace-fx-sync' and status = 'queued'`,
      )
    ).id as number;
    await finish(id, 'partial', null, 'timeout after 120000ms');
    const r = await runOf(await job(id));
    expect(r.status).toBe('running');
    expect(r.invoke_request_id).toBeNull();
    await db.query(`update public.workflow_runs set status = 'failed' where id = $1`, [r.id]);
  });

  it('an admin start goes ahead of cron work', async () => {
    const j = await job(await start('marketplace-fx-sync', '{}', 'admin'));
    expect(j.priority).toBe(40);
    expect((j.payload as Row).body).toMatchObject({ triggered_by: 'admin' });
  });

  it('a start inside a cron automation run carries that run, and the job outcome closes it', async () => {
    const runId = (await one(`select public.admin_automation_run_begin('wf_news_pipeline', 1) id`))
      .id as number;
    const id = await start('news-pipeline');
    const j = await job(id);
    expect(Number(j.automation_run_id)).toBe(Number(runId));
    const run = await one(`select * from public.admin_automation_runs where id = $1`, [runId]);
    expect((run.summary as Row).job_id).toBe(id);
    // The context is consumed, so a second start in this backend is not filed.
    expect((await one(`select count(*)::int n from private.admin_automation_run_contexts`)).n).toBe(
      0,
    );
    const second = await job(await start('news-pipeline'));
    expect(second.automation_run_id).toBeNull();

    await finish(id, 'failed', { http_status: 503, body: 'down' }, 'HTTP 503');
    const closed = await one(`select * from public.admin_automation_runs where id = $1`, [runId]);
    expect(closed.status).toBe('error');
    expect(closed.finished_at).not.toBeNull();
    expect((await runOf(j)).status).toBe('failed');
  });

  it('does not touch a workflow run that is no longer running', async () => {
    const id = (
      await one(
        `select id from public.runtime_jobs where payload->>'function' = 'pipeline-executor' and status = 'queued' order by id desc limit 1`,
      )
    ).id as number;
    const j = await job(id);
    await db.query(`update public.workflow_runs set status = 'cancelled' where id = $1`, [
      (j.payload as Row).workflow_run_id,
    ]);
    await finish(id, 'succeeded', { http_status: 200, body: {} });
    expect((await runOf(j)).status).toBe('cancelled');
  });

  it('a disabled or unknown workflow still raises', async () => {
    await expect(start('nope')).rejects.toThrow(/not found or disabled/);
  });

  it('no longer posts through pg_net', async () => {
    const d = await one(
      `select pg_get_functiondef('public.enqueue_workflow(text,jsonb,text)'::regprocedure) d`,
    );
    expect(d.d).not.toMatch(/http_post/);
  });
});
