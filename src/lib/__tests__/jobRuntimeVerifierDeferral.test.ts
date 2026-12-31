import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Extract only the existing function definitions from immutable historical
// source. Never replay migrations, cron registrations or real data.
function definition(path: string, name: string) {
  const source = readFileSync('supabase/migrations/' + path + '.sql', 'utf8');
  const anchor = 'create or replace function public.' + name + '(';
  const start = source.indexOf(anchor);
  const end = source.indexOf('$$;', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  expect(source.indexOf(anchor, start + 1)).toBe(-1);
  return source.slice(start, end + 3);
}

it('records a deliberate verifier partial with known counts without requeue or auto-pause', async () => {
  const db = new PGlite();
  try {
    // No connection string, project credentials, actual data or scheduler.
    await db.exec(`
      create schema cron;
      create table cron.job(jobname text);
      create function cron.unschedule(text) returns boolean language plpgsql as $$
      begin raise exception 'unexpected synthetic unschedule'; end $$;
      create table public.runtime_jobs(
        id bigint primary key, status text, locked_by text, lease_until timestamptz,
        run_after timestamptz, attempts integer, max_attempts integer, result jsonb,
        last_error text, finished_at timestamptz, items_examined integer, items_changed integer,
        duration_ms integer, automation_run_id bigint
      );
      create table public.admin_automations(
        id bigint primary key, slug text, action jsonb, enabled boolean, lifecycle_state text,
        consecutive_failures integer, consecutive_partials integer, auto_pause_threshold integer,
        last_run_at timestamptz, last_run_status text
      );
      create table public.admin_automation_runs(
        id bigint primary key, automation_id bigint, automation_slug text, status text,
        finished_at timestamptz, items_examined integer, items_changed integer, error text, summary jsonb
      );
    `);
    await db.exec(definition('99991797004762_job_runtime', 'job_finish'));
    const trigger = definition(
      '20260926191027_automation_reliability_remediation',
      'admin_automation_runs_after_finish',
    );
    // The existing later migration changes only the error auto-pause condition.
    const wakeupPatch = readFileSync(
      'supabase/migrations/99991797868491_keep_job_runtime_wakeup_scheduled.sql',
      'utf8',
    );
    const old = 'if v_now_failures is not null and v_now_failures >= v_threshold then';
    expect(wakeupPatch).toContain(old);
    expect(wakeupPatch).toContain(
      "and new.automation_slug is distinct from ''job_runtime_tick'' then",
    );
    expect(trigger.split(old)).toHaveLength(2);
    await db.exec(
      trigger.replace(
        old,
        old.replace(' then', " and new.automation_slug is distinct from 'job_runtime_tick' then"),
      ),
    );
    await db.exec(`
      create trigger synthetic_finish before insert or update on public.admin_automation_runs
      for each row execute function public.admin_automation_runs_after_finish();
      insert into public.admin_automations values
        (1,'personality_source_verify','{}',true,'active',2,4,3,null,null);
      insert into public.admin_automation_runs values
        (1,1,'personality_source_verify','running',null,null,null,null,'{}');
      insert into public.runtime_jobs(id,status,locked_by,lease_until,attempts,max_attempts,automation_run_id)
        values (1,'running','synthetic',now()+interval '1 hour',1,3,1);
    `);
    const result = {
      http_status: 200,
      body: {
        partial: true,
        reason: 'verifier_deadline_deferred',
        examined: 2,
        processed: 2,
        changed: 1,
        deferred: 3,
      },
    };
    const finish = await db.query(
      "select public.job_finish(1,'synthetic','partial',$1::jsonb,'verifier deadline reached; remaining candidates deferred',2,1,100,false) as result",
      [JSON.stringify(result)],
    );
    expect(finish.rows).toEqual([{ result: { finished: true, status: 'partial' } }]);
    expect(
      (
        await db.query(
          'select status, items_examined, items_changed, attempts, (lease_until is null) as lease_released, result from public.runtime_jobs',
        )
      ).rows,
    ).toEqual([
      {
        status: 'partial',
        items_examined: 2,
        items_changed: 1,
        attempts: 1,
        lease_released: true,
        result,
      },
    ]);
    expect(
      (
        await db.query(
          "select status,items_examined,items_changed,(finished_at is not null) as finished,summary->'result' as result from public.admin_automation_runs",
        )
      ).rows,
    ).toEqual([{ status: 'partial', items_examined: 2, items_changed: 1, finished: true, result }]);
    const unchanged = await db.query(
      'select enabled,lifecycle_state,consecutive_failures,consecutive_partials,last_run_status from public.admin_automations',
    );
    expect(unchanged.rows).toEqual([
      {
        enabled: true,
        lifecycle_state: 'active',
        consecutive_failures: 2,
        consecutive_partials: 5,
        last_run_status: 'partial',
      },
    ]);
    // Duplicate/late report cannot replace confirmed terminal counts or
    // increment the partial/failure streak again.
    await db.query("select public.job_finish(1,'synthetic','failed',null,'late',9,9,200,true)");
    expect(
      (await db.query('select status,items_examined,items_changed from public.runtime_jobs')).rows,
    ).toEqual([{ status: 'partial', items_examined: 2, items_changed: 1 }]);
    expect(
      (
        await db.query(
          'select enabled,lifecycle_state,consecutive_failures,consecutive_partials,last_run_status from public.admin_automations',
        )
      ).rows,
    ).toEqual(unchanged.rows);
  } finally {
    await db.close();
  }
}, 60_000);
