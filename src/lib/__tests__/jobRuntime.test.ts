/**
 * Guards for the job runtime (docs/architecture/job-runtime.md).
 *
 * The SQL assertions run over COMMENT-STRIPPED migration text: the headers
 * quote the very phrases asserted here, so an unstripped search would pass
 * with the statement deleted.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  jobRuntimeProblems,
  MAX_DUE_AGE_S,
  MAX_LOW_PRIORITY_DUE_AGE_S,
} from '../../../scripts/lib/job-runtime-signals.mjs';

const ROOT = join(__dirname, '../../..');
const RUNTIME = '99991797004762_job_runtime';
const ADOPT = '99991797004764_job_runtime_event_sources';

function sql(name: string): string {
  const raw = readFileSync(join(ROOT, 'supabase/migrations', `${name}.sql`), 'utf8');
  return raw
    .split('\n')
    .map((l) => l.replace(/^\s*--.*$/, ''))
    .join('\n');
}

/** Body of one CREATE FUNCTION, from its header to its closing $$;. */
function fnBody(src: string, name: string): string {
  const start = src.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} is defined`).toBeGreaterThanOrEqual(0);
  const open = src.indexOf('as $$', start);
  const close = src.indexOf('$$;', open + 5);
  expect(open).toBeGreaterThan(start);
  expect(close).toBeGreaterThan(open);
  return src.slice(open, close);
}

const healthy = {
  probe_ok: true,
  managed_automations: 14,
  tick_enabled: true,
  managed_not_enqueuing: [],
  oldest_due_age_s: 30,
  expired_leases: 0,
  failed_24h: 0,
  partial_24h: 0,
};

describe('jobRuntimeProblems', () => {
  it('passes a healthy runtime', () => {
    expect(jobRuntimeProblems(healthy)).toEqual({ errors: [], warnings: [] });
  });

  it('fails a missing or empty probe instead of reading it as clean', () => {
    expect(jobRuntimeProblems(null).errors).toHaveLength(1);
    expect(jobRuntimeProblems({}).errors).toHaveLength(1);
  });

  it('fails when jobs are enqueued but the tick is off', () => {
    expect(jobRuntimeProblems({ ...healthy, tick_enabled: false }).errors[0]).toMatch(
      /tick is disabled/,
    );
  });

  it('fails a queue that is not draining, and only past the bound', () => {
    expect(jobRuntimeProblems({ ...healthy, oldest_due_age_s: MAX_DUE_AGE_S }).errors).toEqual([]);
    expect(
      jobRuntimeProblems({ ...healthy, oldest_due_age_s: MAX_DUE_AGE_S + 1 }).errors[0],
    ).toMatch(/not draining/);
  });

  it('holds each priority to its own due-wait limit when the probe reports them', () => {
    const at = (byPriority: Record<string, number>) =>
      jobRuntimeProblems({
        ...healthy,
        oldest_due_age_s: 99_999,
        oldest_due_age_s_by_priority: byPriority,
      });

    // The 2026-12-13 15:40 shape: regular work current, translations waiting ~29 min.
    expect(at({ '10': 20, '100': 600, '150': 1760 }).errors).toEqual([]);
    // Regular work past 900 s still fails.
    expect(at({ '100': MAX_DUE_AGE_S + 1 }).errors[0]).toMatch(/priority-100 .* not draining/);
    // Low-priority work fails only past its own, longer limit.
    expect(at({ '200': MAX_LOW_PRIORITY_DUE_AGE_S }).errors).toEqual([]);
    expect(at({ '200': MAX_LOW_PRIORITY_DUE_AGE_S + 1 }).errors[0]).toMatch(/priority-200/);
    // The overall figure is ignored once the breakdown is present.
    expect(at({}).errors).toEqual([]);
  });

  it('falls back to the single limit when the probe has no breakdown', () => {
    expect(
      jobRuntimeProblems({
        ...healthy,
        oldest_due_age_s: MAX_DUE_AGE_S + 1,
        oldest_due_age_s_by_priority: null,
      }).errors[0],
    ).toMatch(/oldest due job has waited/);
  });

  it('fails unreaped leases and automations scheduled outside the runtime', () => {
    expect(jobRuntimeProblems({ ...healthy, expired_leases: 2 }).errors[0]).toMatch(/never reaped/);
    expect(
      jobRuntimeProblems({ ...healthy, managed_not_enqueuing: ['ev_fill_qcal'] }).errors[0],
    ).toMatch(/ev_fill_qcal/);
  });

  it('only warns on per-job failures, which auto-pause already handles', () => {
    const p = jobRuntimeProblems({ ...healthy, failed_24h: 3, partial_24h: 1 });
    expect(p.errors).toEqual([]);
    expect(p.warnings).toHaveLength(2);
  });

  it('says so when nothing is on the runtime, so zeros are not read as health', () => {
    expect(jobRuntimeProblems({ ...healthy, managed_automations: 0 }).warnings[0]).toMatch(
      /measure nothing/,
    );
  });
});

describe('check-pipeline-health wiring', () => {
  const src = readFileSync(join(ROOT, 'scripts/check-pipeline-health.mjs'), 'utf8');

  it('calls the sentinel and feeds it to the rule', () => {
    expect(src).toContain('`${BASE}/rest/v1/rpc/job_runtime_signals`');
    expect(src).toMatch(/jobRuntimeProblems\(await res\.json\(\)\)/);
  });

  it('runs before the terminal exit, so a failure can fail the job', () => {
    const call = src.indexOf('rest/v1/rpc/job_runtime_signals');
    const exit = src.lastIndexOf('process.exit(1)');
    expect(call).toBeGreaterThan(0);
    expect(call).toBeLessThan(exit);
    expect(src.slice(exit)).not.toMatch(/fetch\(/);
  });
});

describe(`migration ${RUNTIME}`, () => {
  const src = sql(RUNTIME);

  it('patches the reaper by exactly-once replacement, never by restating it', () => {
    expect(src).toContain(`$s$NOT coalesce(summary,'{}'::jsonb) ? 'pipeline_run_id'$s$`);
    expect(src).toContain(
      `$s$NOT (coalesce(summary,'{}'::jsonb) ?| array['pipeline_run_id','job_id'])$s$`,
    );
    expect(src).toMatch(/if v_n <> 1 then\s+raise exception/);
    expect(src).not.toMatch(/create or replace function public\.admin_automation_reap_runs/);
  });

  it('enqueue stops on a disabled registry row before creating anything', () => {
    const body = fnBody(src, 'job_enqueue_automation');
    const disabled = body.indexOf('if not a.enabled then');
    expect(disabled).toBeGreaterThan(0);
    expect(body.slice(disabled, disabled + 60)).toMatch(/return null;/);
    expect(disabled).toBeLessThan(body.indexOf('insert into public.runtime_jobs'));
  });

  it('enqueue marks its run row so the reaper skips it', () => {
    const body = fnBody(src, 'job_enqueue_automation');
    const running = body.indexOf(`'running', now()`);
    expect(running).toBeGreaterThan(0);
    expect(body.slice(running, running + 200)).toContain(`'job_id', v_job_id`);
  });

  it('enqueue records a skip instead of running a job twice', () => {
    const body = fnBody(src, 'job_enqueue_automation');
    expect(body).toMatch(/on conflict \(dedupe_key\) where status in \('queued', 'running'\)/);
    expect(body).toMatch(/if v_job_id is null then[\s\S]*?'partial'/);
  });

  it('claim serialises claimers and skips locked rows', () => {
    const body = fnBody(src, 'job_claim');
    expect(body).toContain('pg_advisory_xact_lock');
    expect(body).toMatch(/limit least\(.*v_free, 50\)\s+for update skip locked/);
  });

  it('an expired lease closes partial (outcome unknown), never error', () => {
    const body = fnBody(src, 'job_claim');
    const expire = body.slice(
      body.indexOf('lease_until < now()'),
      body.indexOf('delete from public.runtime_jobs'),
    );
    expect(expire).toContain(`set status = 'partial'`);
    expect(expire).not.toMatch(/'error'|'failed'/);
  });

  it('finish refuses a report from a worker that no longer owns the job', () => {
    const body = fnBody(src, 'job_finish');
    expect(body).toMatch(
      /if j\.status <> 'running' or j\.locked_by is distinct from p_worker then/,
    );
    const guard = body.indexOf('j.locked_by is distinct from p_worker');
    const terminal = body.indexOf('update public.admin_automation_runs');
    expect(guard).toBeLessThan(terminal);
    expect(body.slice(guard, body.indexOf('end if;', guard))).toMatch(
      /return jsonb_build_object\('finished', false/,
    );
  });

  it('finish only writes a run row that is still open', () => {
    const body = fnBody(src, 'job_finish');
    expect(body).toMatch(/where id = j\.automation_run_id and finished_at is null;/);
  });

  it('a function name in a payload cannot name another host', () => {
    expect(src).toContain(`coalesce(payload->>'function', '') ~ '^[a-z0-9][a-z0-9-]{1,62}$'`);
  });

  it('none of the runtime is reachable from the browser', () => {
    for (const f of [
      'job_enqueue_automation(text)',
      'job_claim(text, integer, integer)',
      'job_runtime_signals()',
    ]) {
      expect(src).toContain(`revoke all on function public.${f} from public, anon, authenticated;`);
      expect(src).toContain(`grant execute on function public.${f} to service_role;`);
    }
    expect(src).toContain('revoke all on public.runtime_jobs from public, anon, authenticated;');
  });

  it('the tick only posts when a job is due or a lease has expired', () => {
    const cmd = src.slice(src.indexOf('$cmd$SELECT net.http_post('), src.indexOf(')$cmd$') + 6);
    expect(cmd).toContain('/functions/v1/job-runner');
    expect(cmd).toMatch(/WHERE EXISTS \(\s+SELECT 1 FROM public\.runtime_jobs/);
    expect(cmd).toContain(`status = 'queued' AND run_after <= now()`);
    expect(cmd).toContain(`status = 'running' AND lease_until < now()`);
  });
});

describe(`migration ${ADOPT}`, () => {
  const src = sql(ADOPT);

  it('adopts exactly the 14 event sources, each to its own function', () => {
    const rows = [...src.matchAll(/\('(ev_fill_[a-z0-9_]+)',\s+'(source-[a-z0-9-]+)'\)/g)];
    expect(rows).toHaveLength(14);
    for (const [, slug, fn] of rows) {
      expect(fn.replace(/^source-/, '').replace(/-/g, '_')).toBe(slug.replace(/^ev_fill_/, ''));
    }
  });

  it('derives body and timeout from the live command rather than retyping them', () => {
    const body = fnBody(src, 'job_runtime_adopt_invoke_automation');
    expect(body).toMatch(/v_body := substring\(v_cmd from/);
    expect(body).toMatch(/v_tmo\s+:= substring\(v_cmd from/);
    expect(body).toContain(`'legacy_command', v_cmd`);
  });

  it('skips a command that no longer has the expected shape instead of guessing', () => {
    const body = fnBody(src, 'job_runtime_adopt_invoke_automation');
    expect(body).toMatch(/return 'skipped: command does not post to '/);
    expect(body).toMatch(/return 'skipped: command does not post exactly once'/);
    expect(body).toMatch(/return 'skipped: body does not parse'/);
  });

  it('keeps the registry and the live cron on the same command', () => {
    const body = fnBody(src, 'job_runtime_adopt_invoke_automation');
    expect(body).toContain(`'command', v_new`);
    expect(body).toContain('perform cron.alter_job(v_jobid, command => v_new)');
  });

  it('ships a rollback that restores the legacy command in both places', () => {
    const body = fnBody(src, 'job_runtime_revert_automation');
    expect(body).toContain(`jsonb_build_object('command', a.action->>'legacy_command')`);
    expect(body).toContain(
      `admin_automation_effective_command(a.slug, a.action->>'legacy_command')`,
    );
  });

  it('asserts the end state, including the live cron command', () => {
    const verify = src.slice(src.indexOf('do $verify$'));
    expect(verify).toMatch(/j\.command <> a\.action->>'command'/);
    expect(verify).toMatch(/raise exception 'P1 failed/);
  });
});
