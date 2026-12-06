import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { latestFunctionDefinition, withIsolatedPostgres } from './isolated-postgres.mjs';

test('reaper has bounded progress and retains response verdicts; Lavender preserves leases and source errors', () => withIsolatedPostgres((sql) => {
  sql(`create schema private;create schema net;create schema cron;
    create table admin_automation_runs(id bigint primary key,started_at timestamptz,status text,finished_at timestamptz,error text,summary jsonb);
    create table admin_automation_run_requests(run_id bigint,request_id bigint,created_at timestamptz,timeout_ms integer,url text);
    create table net._http_response(id bigint,created timestamptz,status_code integer,timed_out boolean,error_msg text,content text);
    create table net.http_request_queue(id bigint);
    create function private.automation_response_failed(text) returns boolean language sql as $$select coalesce($1::jsonb->>'success'='false',false)$$;
    create table admin_automations(slug text primary key,name text,description text,managed_by text,trigger jsonb,action jsonb,schedule text,
      enabled boolean,lifecycle_state text,consecutive_failures int default 0,consecutive_partials int default 0,last_run_status text,auto_pause_threshold int default 3);
    create table admin_automation_tracked_callers(fn_name text);
    create table cron.job(jobid bigint generated always as identity,jobname text unique,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job(jobname,schedule,command)values($1,$2,$3)
      on conflict(jobname)do update set schedule=$2,command=$3,active=true returning jobid$$;
    create table ingestion_sources(slug text primary key,is_enabled boolean,last_error text,last_run_at timestamptz,last_success_at timestamptz,updated_at timestamptz);
    create table pipeline_runs(id uuid primary key,pipeline_name text,status text,updated_at timestamptz,node_states jsonb,pipeline_snapshot jsonb,context jsonb,error_message text,created_at timestamptz default now());
    create table test_messages(id bigint generated always as identity,msg jsonb);
    create function pgmq_send(p_queue text,p_msg jsonb,p_delay integer default 0)returns bigint language sql as $$insert into public.test_messages(msg)values(p_msg)returning id$$;
  `);
  for (const name of ['admin_automation_reap_runs','admin_automation_reap_tick','recover_lavenderatlas_pipeline','admin_automation_effective_command']) sql(latestFunctionDefinition('public.' + name));
  sql(`insert into admin_automation_runs select n,now()-interval '2 days','running',null,null,null from generate_series(1,501)n;
    insert into ingestion_sources values('lavenderatlas',true,null,now(),null,now());
    insert into pipeline_runs(id,pipeline_name,status,error_message)values('00000000-0000-4000-8000-000000000001','lavenderatlas-weekly-sync','failed','fixture_failure');`);
  assert.equal(JSON.parse(sql(`select admin_automation_reap_tick()`)).finalized, 501, 'negative control: original reaper is unbounded');
  assert.throws(() => sql(`select recover_lavenderatlas_pipeline()`), /ambiguous|not assigned/, 'negative control: original alias collides');
  sql(latestFunctionDefinition('public.recover_lavenderatlas_pipeline').replace(/DECLARE/i,
    '-- Documentation example only: last_error=failed_run.error_message\nDECLARE'));
  sql(`update admin_automation_runs set status='running',finished_at=null;
    insert into admin_automations(slug,enabled,lifecycle_state,consecutive_failures)
    values('admin_automation_reap',false,'auto_paused',3),('lavenderatlas_pipeline_recovery',false,'auto_paused',3),('unrelated',false,'paused',2);`);
  const name = readdirSync('supabase/migrations').find((file) => file.endsWith('_cron_reaper_and_recovery_bounds.sql'));
  const migration = readFileSync('supabase/migrations/' + name, 'utf8');
  sql(migration);
  assert.equal(JSON.parse(sql(`select admin_automation_reap_tick()`)).finalized, 500);
  assert.equal(sql(`select count(*) from admin_automation_runs where status='running'`), '1');
  assert.equal(JSON.parse(sql(`select admin_automation_reap_tick()`)).finalized, 1);
  sql(`insert into admin_automation_runs select n,now()-interval '20 minutes','running',null,null,null from generate_series(1001,1003)n;
    insert into admin_automation_run_requests select n,n,now()-interval '20 minutes',1000,'https://example.test' from generate_series(1001,1003)n;
    insert into net._http_response values
      (1001,now()-interval '19 minutes 59 seconds',200,false,null,'{"success":true}'),
      (1002,now()-interval '19 minutes 59 seconds',500,false,null,'{"success":false}'),
      (1003,now(),200,false,null,'{"success":true}');`);
  sql(`select admin_automation_reap_tick()`);
  assert.equal(sql(`select string_agg(status,',' order by id)from admin_automation_runs where id>=1001`), 'success,error,partial', 'late reused response IDs must remain unknown, not successful');
  assert.equal(sql(`select recover_lavenderatlas_pipeline()`), '0');
  assert.equal(sql(`select last_error from ingestion_sources where slug='lavenderatlas'`), 'fixture_failure');
  sql(`insert into pipeline_runs values('00000000-0000-4000-8000-000000000002','lavenderatlas-weekly-sync','running',now()-interval '6 minutes',
    '{"stage":{"status":"pending"}}','{"edges":[]}','{}',null,now());`);
  assert.equal(sql(`select recover_lavenderatlas_pipeline()`), '1');
  assert.equal(sql(`select recover_lavenderatlas_pipeline()`), '0', 'recovered node must not be enqueued twice');
  assert.equal(sql(`select count(*)from test_messages`), '1');
  sql(`update pipeline_runs set updated_at=now()-interval '6 minutes',node_states=jsonb_build_object('stage',jsonb_build_object('status','running','lease_until',now()+interval '1 hour')) where status='running'`);
  assert.equal(sql(`select recover_lavenderatlas_pipeline()`), '0', 'valid worker lease must remain untouched');
  sql(migration);
  assert.equal(sql(`select count(*)from cron.job where active`), '2', 'repair stays idempotent');
  assert.equal(sql(`select enabled=false and consecutive_failures=2 from admin_automations where slug='unrelated'`), 't');
  assert.equal(sql(`select bool_and(enabled and consecutive_failures=0 and auto_pause_threshold=3)from admin_automations where slug<>'unrelated'`), 't');
}));
