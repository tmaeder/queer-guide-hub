import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sql = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
function reaper(name: string, fn: string) {
  const source = sql(name);
  const start = source.toLowerCase().indexOf('create or replace function public.' + fn + '(');
  return source.slice(start, source.indexOf('$function$;', start) + 11);
}

it('skips idle response scans but still reaps timeouts and reconciles active requests', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
 create schema cron;
 create table cron.job(jobname text,schedule text);
 create table admin_automations(slug text,action jsonb,schedule text);
 create function cron_reschedule_logged(text,text,text) returns boolean language sql as 'select true';
 create table review_queue(id int,review_type text,status text,resolved_by int);
 create table event_quality_issues(id int,status text,reviewed_by int,resolution text,issue_code text);
 create table i18n_translation_targets(id int,last_request_id bigint,last_status int,last_error text,last_success_at timestamptz,last_resolved_at timestamptz,consecutive_failures int);
 create table workflow_definitions(id int,timeout_seconds int);
 create table workflow_runs(status text,queue_name text,invoke_request_id bigint,definition_id int,started_at timestamptz,error_message text,output_result jsonb,completed_at timestamptz,duration_ms int,updated_at timestamptz);
 insert into workflow_runs(status,started_at) values ('running',now()-interval '1 hour');
 `);
    await db.exec(
      reaper('99991790380618_i18n_dispatch_observability', 'run_i18n_translation_reap'),
    );
    await db.exec(
      reaper(
        '20260918164734_reap_stuck_workflow_runs_tolerates_truncated_json',
        'reap_stuck_workflow_runs',
      ),
    );
    const patch = sql('99991798545791_review_io_contention');
    await db.exec(patch);
    await db.exec(patch);
    // No response table exists yet, so any idle scan fails.
    const reap = async () =>
      (
        await db.query(
          'select run_i18n_translation_reap() translations, reap_stuck_workflow_runs() workflows',
        )
      ).rows[0];
    expect(await reap()).toMatchObject({ translations: { ok: 0, still_open: 0 }, workflows: 1 });
    await db.exec(`create schema net;
 create table net._http_response(id bigint,status_code int,timed_out boolean,error_msg text,content text);
 insert into net._http_response values(10,200,false,null,'{"ok":true}');
 insert into workflow_runs(status,queue_name,invoke_request_id,started_at) values ('running','direct',10,now());
 insert into i18n_translation_targets(id,last_request_id) values(1,10),(2,11);`);
    expect(await reap()).toMatchObject({ translations: { ok: 1, still_open: 1 }, workflows: 1 });
    expect(
      (await db.query('select status from workflow_runs where invoke_request_id=10')).rows,
    ).toEqual([{ status: 'completed' }]);
  } finally {
    await db.close();
  }
}, 60000);
