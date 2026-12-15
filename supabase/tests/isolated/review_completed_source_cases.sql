\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema cron;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create table public.admin_automations(slug text primary key,name text,description text,managed_by text,enabled boolean,trigger jsonb,
 schedule text,action jsonb,lifecycle_state text,updated_at timestamptz default now());
create table public.admin_review_sources(queue_key text primary key,view_name text,active boolean);
create table public.admin_review_cases(id uuid primary key,family text,review_queue_type text,item jsonb,members jsonb,active boolean default true,
 fingerprint text default 'current',updated_at timestamptz default now());
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.tag_suggestions(id uuid primary key,status text);
create table public.other_items(id uuid primary key,status text);
create view public.source_tags as select id from public.tag_suggestions where status='pending';
create view public.source_other as select id from public.other_items where status='pending';
insert into public.admin_review_sources values('tags','source_tags',true),('other','source_other',true),('disabled','source_other',false);
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin
 insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;return 1;end$$;
create function public.admin_automation_effective_command(text,text) returns text language sql as $$select $2$$;
\ir ../../migrations/99991797263000_review_completed_source_cases.sql
\ir ../../migrations/99991797263001_review_case_closure_stream.sql
\ir ../../migrations/99991797332756_review_completed_business_link_cases.sql
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
insert into public.tag_suggestions select fixture_id(n::text),case n when 1 then 'approved' when 2 then 'rejected' else 'pending' end from generate_series(1,8)n;
insert into public.admin_review_cases(id,family,review_queue_type,item,members)
 select fixture_id('case'||n),'record','tags',jsonb_build_object('id',fixture_id(n::text),'queue_type','tags'),
  jsonb_build_array(jsonb_build_object('id',fixture_id(n::text),'queue_type','tags')) from generate_series(1,8)n;
update public.tag_suggestions set status='approved' where id in(fixture_id('4'),fixture_id('5'),fixture_id('6'),fixture_id('7'),fixture_id('8'));
update public.admin_review_cases set members=members||members where id=fixture_id('case4');
update public.admin_review_cases set members='[]' where id=fixture_id('case5');
update public.admin_review_cases set members=jsonb_set(members,'{0,id}',to_jsonb(fixture_id('unrelated')::text)) where id=fixture_id('case6');
update public.admin_review_cases set family='venue' where id=fixture_id('case7');
update public.admin_review_cases set review_queue_type='disabled',item=jsonb_set(item,'{queue_type}','"disabled"'),members=jsonb_set(members,'{0,queue_type}','"disabled"') where id=fixture_id('case8');
insert into public.other_items values(fixture_id('other'),'pending');
insert into public.admin_review_cases(id,family,review_queue_type,item,members) values(fixture_id('other-case'),'record','other',
 jsonb_build_object('id',fixture_id('other'),'queue_type','other'),jsonb_build_array(jsonb_build_object('id',fixture_id('other'),'queue_type','other')));
create table public.business_findings(id uuid primary key,state text);
create view public.source_business as select id from public.business_findings where state='pending';
insert into public.admin_review_sources values('business-quality','source_business',true);
insert into public.business_findings select fixture_id('business'||n),case n when 2 then 'pending' else 'pass' end from generate_series(1,7)n;
insert into public.admin_review_cases(id,family,review_queue_type,item,members)
 select fixture_id('business-case'||n),'business_link','business-quality',
 jsonb_build_object('id',fixture_id('business'||n),'queue_type','business-quality'),
 jsonb_build_array(jsonb_build_object('id',fixture_id('business'||n),'queue_type','business-quality')) from generate_series(1,7)n;
update public.admin_review_cases set members=members||members where id=fixture_id('business-case3');
update public.admin_review_cases set members='[]' where id=fixture_id('business-case4');
update public.admin_review_cases set members=jsonb_set(members,'{0,id}',to_jsonb(fixture_id('unrelated')::text)) where id=fixture_id('business-case5');
update public.admin_review_cases set item=jsonb_set(item,'{queue_type}','"other"') where id=fixture_id('business-case6');
update public.admin_review_cases set family='private' where id=fixture_id('business-case7');
do $test$
declare r jsonb; sources_before jsonb;
begin
 select jsonb_agg(to_jsonb(s) order by id) into sources_before from public.tag_suggestions s;
 assert (select schedule='1-59/5 * * * *' from cron.job where jobname='review_case_reconcile'), 'Recurring job missing';
 r:=api_private.reconcile_completed_record_cases(2000,true);
 assert r->>'completed_cases'='3' and r->>'cases_closed'='0', 'Dry run did not identify only terminal sources';
 assert (select count(*) from public.admin_review_cases where not active)=0;
 assert api_private.reconcile_completed_record_cases(0,false)->>'cases_closed'='0';
 update public.admin_automations set enabled=false;
 assert api_private.reconcile_completed_record_cases(2000,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 assert api_private.reconcile_completed_record_cases(1,false)->>'cases_closed'='1', 'Batch cap ignored';
 assert api_private.reconcile_completed_record_cases(2000,false)->>'cases_closed'='2';
 assert api_private.reconcile_completed_record_cases(2000,false)->>'cases_closed'='0', 'Reconciliation not idempotent';
 assert (select count(*) from public.admin_review_cases where not active)=3;
 assert (select count(*) from public.admin_review_repairs)=3, 'Missing audit';
 assert not(select active from public.admin_review_cases where id=fixture_id('business-case1')),'Completed business link still visible';
 assert(select bool_and(active) from public.admin_review_cases where id in(select fixture_id('business-case'||n) from generate_series(2,7)n)),'Open, grouped, inconsistent or private business case hidden';
 assert(select count(*)=6 from public.business_findings where state='pass'),'Finding state changed';
 assert sources_before=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s), 'Reconciliation changed decisions';
 assert (select active from public.admin_review_cases where id=fixture_id('case3')), 'Pending source hidden';
 assert (select active from public.admin_review_cases where id=fixture_id('other-case')), 'Another pending source hidden';
 assert (select bool_and(active) from public.admin_review_cases where id in(fixture_id('case4'),fixture_id('case5'),fixture_id('case6'),fixture_id('case7'),fixture_id('case8'))), 'Mixed, empty, inconsistent, grouped or disabled case hidden';
 assert not has_function_privilege('anon','api_private.reconcile_completed_record_cases(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_completed_record_cases(integer,boolean)','execute');
 raise notice 'Source lifecycle: terminal-only closure, source immutability, batch cap, pauses, idempotence, audit, 13 preservation cases including business family, grouped business cases and private families and recurring schedule passed';
end $test$;
rollback;
