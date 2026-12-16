import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dedupDecisionEntityType } from '../../supabase/functions/_shared/content-registry.ts';
import { latestFunctionDefinition, withIsolatedPostgres } from './isolated-postgres.mjs';

test('Resume restores only its schedule atomically, preserving role, terminal and queue ownership guards', () => withIsolatedPostgres((sql) => {
  sql(`create schema api_private;create schema cron;create role anon;create role authenticated;
    create type app_role as enum('admin','moderator','editor');
    create table test_role_allowed(allowed boolean);insert into test_role_allowed values(true);
    create function has_any_role_jwt(app_role[])returns boolean language sql stable as $$select allowed from public.test_role_allowed$$;
    create table admin_automations(id uuid default gen_random_uuid(),slug text primary key,action jsonb,schedule text,
      enabled boolean not null,lifecycle_state text,consecutive_failures int,updated_at timestamptz);
    create table admin_automation_tracked_callers(fn_name text);
    create table cron.job(jobid bigserial,jobname text unique,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text)returns bigint language plpgsql as $$declare result bigint;begin
      if $2='invalid' then raise exception 'invalid schedule';end if;
      insert into cron.job(jobname,schedule,command)values($1,$2,$3)on conflict(jobname)
        do update set schedule=$2,command=$3,active=true returning jobid into result;return result;end$$;
    create function cron.unschedule(text)returns boolean language sql as $$with removed as(delete from cron.job where jobname=$1 returning 1)select exists(select 1 from removed)$$;
    `);
  sql(latestFunctionDefinition('public.admin_automation_effective_command'));
  sql(latestFunctionDefinition('public.admin_automation_set_enabled','20261021174528')
    .replace('public.admin_automation_set_enabled(', 'api_private.admin_automation_set_enabled('));
  sql(latestFunctionDefinition('public.set_jev_review_enabled','99991797429275'));
  sql(`revoke all on function public.set_jev_review_enabled(boolean) from public;
    grant execute on function public.set_jev_review_enabled(boolean) to authenticated;`);
  sql(`create function public.admin_automation_set_enabled(text,boolean)returns jsonb language sql as $$select api_private.admin_automation_set_enabled($1,$2)$$;
    insert into admin_automations(slug,action,schedule,enabled,lifecycle_state,consecutive_failures)values
      ('review_jev','{"type":"cron","jobname":"review_jev","command":"select public.job_enqueue_automation(''review_jev'')"}','4-59/5 * * * *',false,'auto_paused',3),
      ('unrelated','{"type":"cron","command":"select 1"}','* * * * *',false,'paused',7),
      ('queue-child','{"type":"queue_stage"}',null,false,'paused',2);`);
  sql(`select public.admin_automation_set_enabled('review_jev',true)`);
  assert.equal(sql(`select count(*)from cron.job`),'0','negative control: enabled registry row has no schedule');
  sql(`update admin_automations set enabled=false,lifecycle_state='auto_paused',consecutive_failures=3 where slug='review_jev'`);
  const name=readdirSync('supabase/migrations').find(f=>f.endsWith('_automation_resume_cron.sql'));
  sql(readFileSync('supabase/migrations/'+name,'utf8'));
  assert.equal(sql(`select not has_function_privilege('anon','public.set_jev_review_enabled(boolean)','execute')
    and has_function_privilege('authenticated','public.set_jev_review_enabled(boolean)','execute')`),'t');
  sql(`select public.set_jev_review_enabled(true)`);
  assert.equal(sql(`select enabled and lifecycle_state='active' and consecutive_failures=0 from admin_automations where slug='review_jev'`),'t');
  assert.equal(sql(`select schedule||':'||active from cron.job where jobname='review_jev'`),'4-59/5 * * * *:true');
  assert.equal(sql(`select not enabled and consecutive_failures=7 from admin_automations where slug='unrelated'`),'t');
  const job=sql(`select jobid from cron.job`);
  sql(`select public.set_jev_review_enabled(true);select public.admin_automation_set_enabled('queue-child',true)`);
  assert.equal(sql(`select jobid from cron.job`),job,'repeated resume must not add schedules; queue child keeps parent ownership');
  sql(`select public.set_jev_review_enabled(false)`);
  assert.equal(sql(`select count(*)from cron.job`),'0');
  assert.equal(sql(`select not enabled and lifecycle_state='paused' from admin_automations where slug='review_jev'`),'t');
  sql(`update test_role_allowed set allowed=false`);
  assert.throws(()=>sql(`select public.set_jev_review_enabled(true)`),/unauthorized/);
  sql(`update test_role_allowed set allowed=true`);
  assert.throws(()=>sql(`select public.admin_automation_set_enabled('unknown',true)`),/unknown automation/);
  for(const state of ['completed','retired','consolidated']){
    sql(`update admin_automations set lifecycle_state='${state}' where slug='review_jev'`);
    assert.throws(()=>sql(`select public.set_jev_review_enabled(true)`),/terminal automation/);
  }
  sql(`update admin_automations set lifecycle_state='paused',schedule='invalid',consecutive_failures=5 where slug='review_jev'`);
  assert.throws(()=>sql(`select public.set_jev_review_enabled(true)`),/invalid schedule/);
  assert.equal(sql(`select not enabled and lifecycle_state='paused' and consecutive_failures=5 from admin_automations where slug='review_jev'`),'t','failed scheduling must roll back registry update');
  assert.equal(sql(`select count(*)from cron.job`),'0');
}));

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
    insert into admin_automation_runs values(600,now()-interval '3 days','running',null,null,'{"pipeline_run_id":"00000000-0000-4000-8000-000000000099","results":{"checkpoint":true}}');
    insert into admin_automations(slug,enabled,lifecycle_state,consecutive_failures)
    values('admin_automation_reap',false,'auto_paused',3),('lavenderatlas_pipeline_recovery',false,'auto_paused',3),('unrelated',false,'paused',2);`);
  const name = readdirSync('supabase/migrations').find((file) => file.endsWith('_cron_reaper_and_recovery_bounds.sql'));
  const migration = readFileSync('supabase/migrations/' + name, 'utf8');
  sql(migration);
  assert.equal(JSON.parse(sql(`select admin_automation_reap_tick()`)).finalized, 500);
  assert.equal(sql(`select count(*) from admin_automation_runs where status='running'`), '2');
  assert.equal(JSON.parse(sql(`select admin_automation_reap_tick()`)).finalized, 1);
  assert.equal(sql(`select status='running' and summary#>>'{results,checkpoint}'='true' from admin_automation_runs where id=600`),'t','durable ledger must keep checkpoint and worker ownership');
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
  sql(`update admin_automations set enabled=false,lifecycle_state='paused',consecutive_failures=7 where slug='admin_automation_reap';delete from cron.job where jobname='admin_automation_reap'`);sql(migration);
  assert.equal(sql(`select not enabled and consecutive_failures=7 from admin_automations where slug='admin_automation_reap'`),'t');
  assert.equal(sql(`select count(*)from cron.job where jobname='admin_automation_reap'`),'0');
}));


test('derived hotel decisions persist as venue identities and guarded queue recovery retains operator pauses', () => withIsolatedPostgres((sql) => {
  sql(`create schema cron;create schema api_private;
    create table admin_automations(slug text primary key,action jsonb,schedule text,enabled boolean,lifecycle_state text,
      consecutive_failures int default 3,consecutive_partials int default 0,last_run_status text,auto_pause_threshold int default 3,updated_at timestamptz default now());
    create table admin_automation_tracked_callers(fn_name text);
    create table cron.job(jobid bigserial,jobname text unique,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text)returns bigint language sql as $$insert into cron.job(jobname,schedule,command)values($1,$2,$3)on conflict(jobname)do update set command=$3 returning jobid$$;
    create function cron.unschedule(text)returns boolean language sql as $$with removed as(delete from cron.job where jobname=$1 returning 1)select exists(select 1 from removed)$$;
    create table api_private.ingestion_domain_controls(domain text,parent_slug text,required_flags text[]);
    insert into api_private.ingestion_domain_controls values('venue','venue_ingestion_queue',array['vn_drain_dedup']);
    create table ingestion_staging(id uuid,target_table text);
    create table scraper_dedupe_decisions(id uuid default gen_random_uuid(),entity_type text check(entity_type in('venue','event','news_article')),
      entity_a_id uuid,entity_b_id uuid,staging_id uuid,pipeline_run_id uuid,match_method text,confidence float8,decision text,action text,rules_fired jsonb,decided_by text);
  `);
  sql(latestFunctionDefinition('public.admin_automation_effective_command'));
  sql(latestFunctionDefinition('public.record_dedup_decision'));
  sql(latestFunctionDefinition('public.admin_automation_lifecycle_guard'));
  sql(latestFunctionDefinition('api_private.ingestion_domain_schedule_ownership'));
  sql(`create trigger lifecycle before update of enabled,last_run_status on admin_automations for each row execute function public.admin_automation_lifecycle_guard();
    create trigger owner_switch after update of enabled on admin_automations for each row when(new.slug='venue_ingestion_queue')execute function api_private.ingestion_domain_schedule_ownership();`);
  const id='00000000-0000-4000-8000-000000000001';
  const decision=(type)=>`select record_dedup_decision('${type}','${id}',null,null,'none',0,'unique','no_match','{}')is not null`;
  assert.throws(()=>sql("insert into scraper_dedupe_decisions(entity_type)values('hotel')"),/check constraint/,'negative control: matching branch is not a persisted entity');
  assert.equal(sql(decision(dedupDecisionEntityType('hotel','venues'))),'t');
  assert.equal(sql("select entity_type from scraper_dedupe_decisions"),'venue');
  sql(`insert into admin_automations values('venue_ingestion_queue','{"type":"queue_domain","domain":"venue"}',null,false,'auto_paused',3,0,'error',3),
    ('vn_drain_dedup','{"type":"cron","jobname":"vn-drain-dedup","command":"SELECT public.ingestion_domain_backstop_allowed(''venue'');"}','24 * * * *',false,'auto_paused',3,0,'error',3),
    ('unrelated','{}',null,false,'paused',3,0,'error',3);`);
  sql(`update admin_automations set action=action||jsonb_build_object('ingestion_queue_original',jsonb_build_object('action',action,'schedule',schedule,'jobname',action->>'jobname','command','SELECT 1;'))where slug='vn_drain_dedup';
    select cron.schedule('vn-drain-dedup','24 * * * *','SELECT 1;');`);
  const name=readdirSync('supabase/migrations').find(f=>f.endsWith('_restore_venue_dedup_persistence.sql'));
  const migration=readFileSync('supabase/migrations/'+name,'utf8');
  sql(migration);sql(migration);
  sql(`insert into ingestion_staging values('${id}','venues')`);
  assert.equal(sql(decision('hotel')),'t','old edge caller must work before edge rollout');
  sql("update ingestion_staging set target_table='hotels'");
  assert.throws(()=>sql(decision('hotel')),/check constraint/,'unrelated identities must not be mislabeled venues');
  assert.equal(sql('select count(*)from cron.job'),'0','queue-owned stage must not keep an independent cron');
  assert.equal(sql("select action->>'type'='queue_stage' and action->>'parent'='venue_ingestion_queue' and schedule is null from admin_automations where slug='vn_drain_dedup'"),'t');
  assert.equal(sql("select bool_and(enabled and consecutive_failures=0 and auto_pause_threshold=3)from admin_automations where slug<>'unrelated'"),'t');
  assert.equal(sql("select not enabled and consecutive_failures=3 from admin_automations where slug='unrelated'"),'t');
  sql("update admin_automations set enabled=false,lifecycle_state='paused' where slug='venue_ingestion_queue'");
  assert.equal(sql("select position('ingestion_domain_backstop_allowed' in command)>0 from cron.job"),'t');
  sql("update admin_automations set enabled=false,lifecycle_state='auto_paused',last_run_status='auto_paused',consecutive_failures=3 where slug='vn_drain_dedup';delete from cron.job");sql(migration);
  assert.equal(sql('select count(*)from cron.job'),'1','disabled queue owner may use exactly one guarded fallback');
  assert.equal(sql("select not enabled from admin_automations where slug='venue_ingestion_queue'"),'t');
  assert.equal(sql("select enabled from admin_automations where slug='vn_drain_dedup'"),'t');
  sql("update admin_automations set enabled=false,lifecycle_state='paused' where slug<>'unrelated'");sql(migration);
  assert.equal(sql('select bool_and(not enabled)from admin_automations'),'t');
}));

test('official-date recovery retries proven ledger loss without inventing evidence or duplicating runs', () => withIsolatedPostgres((sql) => {
  sql(`create schema cron;
    create table admin_automations(slug text primary key,action jsonb,schedule text,enabled boolean,lifecycle_state text,consecutive_failures int,consecutive_partials int,last_run_status text);
    create table admin_automation_tracked_callers(fn_name text);
    create table cron.job(jobid bigserial,jobname text unique,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text)returns bigint language sql as $$insert into cron.job(jobname,schedule,command)values($1,$2,$3)on conflict(jobname)do update set command=$3 returning jobid$$;
    create table pipeline_definitions(id uuid primary key,is_enabled boolean);
    create table pipeline_runs(id uuid primary key default gen_random_uuid(),pipeline_id uuid,pipeline_name text,status text,started_at timestamptz,triggered_by text,context jsonb,items_total int,created_at timestamptz default now(),error_message text);
    create table admin_automation_runs(id bigint primary key,automation_slug text,summary jsonb);
    insert into pipeline_definitions values(md5('definition')::uuid,true);
    insert into admin_automations values('outxout_official_dates_weekly','{}',null,true,'active',0,0,'success'),
      ('outxout_official_dates_continue','{"type":"cron","jobname":"outxout_official_dates_continue","command":"SELECT 1; -- outxout-official-dates"}','*/5 * * * *',false,'auto_paused',3,0,'error');
    insert into admin_automation_runs values(1,'outxout_official_dates_weekly','{"no_request":true}');
    insert into pipeline_runs(id,pipeline_id,pipeline_name,status,context,created_at,error_message)
    values(md5('failed')::uuid,md5('definition')::uuid,'outxout-official-date-review','failed','{"policy":"outxout-official-dates-v1","examined":6,"review_ledger_id":"1"}',now()-interval '4 days','reaped: running > 86400 s without heartbeat');
  `);
  sql(latestFunctionDefinition('public.admin_automation_effective_command'));
  const migration=readFileSync('supabase/migrations/'+readdirSync('supabase/migrations').find(f=>f.endsWith('_recover_official_date_ledger_owner.sql')),'utf8');
  sql(migration);sql(migration);
  assert.equal(sql('select count(*)from pipeline_runs'),'2');
  assert.equal(sql("select context->>'review_retry_of'=md5('failed')::uuid::text and context->'results'='{}'::jsonb and context->'source_cache'='{}'::jsonb and not context?'review_ledger_id' from pipeline_runs where status='running'"),'t');
  assert.equal(sql("select summary='{"+'"no_request":true'+"}'::jsonb from admin_automation_runs where id=1"),'t');
  assert.equal(sql('select count(*)from cron.job where active'),'1');
  sql("delete from pipeline_runs where status='running';update admin_automation_runs set summary='{}';update admin_automations set lifecycle_state='auto_paused',enabled=false where slug='outxout_official_dates_continue'");sql(migration);
  assert.equal(sql('select count(*)from pipeline_runs'),'1','unproven failures must not create retry runs');
  sql("update admin_automations set enabled=false,lifecycle_state='paused' where slug='outxout_official_dates_continue'");sql(migration);
  assert.equal(sql("select not enabled from admin_automations where slug='outxout_official_dates_continue'"),'t');
}));

test('locked event defers completion without blocking, losing work or editing human-owned fields', () => withIsolatedPostgres((sql) => {
  sql(`create extension dblink;
    create table events(id uuid primary key,duplicate_of_id uuid,status text,start_date timestamptz,end_date timestamptz,field_provenance jsonb,
      description text,venue_name text,address text,age_restriction text,accessibility_attributes text[],target_groups text[],website text,images text[],updated_at timestamptz);
    create table event_gap_queue(event_id uuid,lane text,lease_token uuid,lease_until timestamptz,next_attempt_at timestamptz,last_outcome text,
      last_details jsonb,updated_at timestamptz,attempts int default 0,input_hash text,no_change_streak int default 0,fields_filled int default 0);
    create table event_quality_current(event_id uuid);
    create table event_quality_signals(event_id uuid,signal_type text,value numeric,source text,details jsonb);
    create function event_quality_url_is_safe(text)returns boolean language sql as $$select true$$;
    create function event_gap_input(events,text)returns text language sql as $$select 'same-input'::text$$;
    create table admin_automations(slug text,action jsonb,schedule text,lifecycle_state text,enabled boolean,consecutive_failures int,consecutive_partials int,last_run_status text);
    insert into events(id,status,description,field_provenance)values(md5('event')::uuid,'active','Human description','{"description":{"source":"human"}}');
    insert into event_gap_queue(event_id,lane,lease_token,lease_until,input_hash)values(md5('event')::uuid,'image',md5('token')::uuid,now()+interval '1 hour','same-input');
  `);
  sql(latestFunctionDefinition('public.finish_event_gap'));
  const lock=`select dblink_connect('editor','host='||current_setting('unix_socket_directories')||' dbname=postgres');
    select dblink_exec('editor','begin');select dblink_exec('editor',\"update public.events set description=description where id=md5('event')::uuid\");`;
  // SQL literals use dollar quotes so both backends execute identical controls.
  const held=lock.replace(/"([^"]+)"/g, (_,query)=>'$editor$'+query+'$editor$');
  const finish="public.finish_event_gap(md5('event')::uuid,'image',md5('token')::uuid)";
  assert.throws(()=>sql(`set statement_timeout='500ms';${held}select ${finish}`),/statement timeout/,'negative control: original function waits for the editor');
  const migration=readFileSync('supabase/migrations/'+readdirSync('supabase/migrations').find(f=>f.endsWith('_defer_locked_event_gap_completion.sql')),'utf8');
  sql(migration);sql(migration);
  const result=sql(`set statement_timeout='500ms';${held}select ${finish};select dblink_exec('editor','rollback');`);
  assert.match(result,/"reason": "event_locked"/);
  assert.equal(sql("select lease_token is null and lease_until is null and attempts=0 and no_change_streak=0 and input_hash='same-input' and next_attempt_at>now()+interval '4 minutes' from event_gap_queue"),'t');
  assert.equal(sql("select description='Human description' and field_provenance#>>'{description,source}'='human' from events"),'t');
  sql("update event_gap_queue set lease_token=md5('token')::uuid,lease_until=now()+interval '1 hour'");
  assert.equal(JSON.parse(sql('select '+finish)).outcome,'no_change');
  assert.equal(sql('select attempts from event_gap_queue'),'1');
}));
