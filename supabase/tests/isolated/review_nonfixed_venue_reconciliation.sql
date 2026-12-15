\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_user<>'service_role' and not exists(select 1 from pg_roles where rolname=current_user and rolsuper)
 then raise insufficient_privilege;end if;end$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function public.dedup_despace(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create table public.events(id uuid primary key,title text,venue_name text default 'Multiple venues',address text,venue_id uuid,city_id uuid,country_id uuid);
create table public.venues(id uuid primary key,name text,duplicate_of_id uuid,closed_at timestamptz,city_id uuid);
create table public.cities(id uuid primary key,name text);
create table public.review_queue(id uuid primary key,entity_id uuid,entity_type text default 'event',review_type text default 'venue_link_candidate',
 status text default 'pending',resolved_by uuid,resolved_at timestamptz,created_at timestamptz default now(),details jsonb default '{}');
create table public.event_quality_issues(id uuid primary key,event_id uuid,issue_code text default 'NAMED_VENUE_UNLINKED',status text default 'open',
 detector text default 'event-quality-scan',reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text,evidence jsonb default '{}');
create table public.event_quality_current(event_id uuid primary key,issue_codes text[] default array['NAMED_VENUE_UNLINKED'],open_issue_codes text[] default array['NAMED_VENUE_UNLINKED']);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.admin_review_cases(id uuid primary key,family text default 'venue',active boolean default true,item jsonb,members jsonb,
 review_queue_type text default 'general-review',fingerprint text default 'unchanged',updated_at timestamptz default now());
create table public.admin_review_research_jobs(case_id uuid,status text,lease_expires_at timestamptz);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.admin_review_sources(queue_key text,view_name text,active boolean);
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('review_automatic_resolution',true),('review_case_reconcile',true);
create table public.fixture_visible_source(id uuid primary key);
create function public.admin_review_item(text,uuid) returns jsonb language sql stable as $$
 select case when exists(select 1 from public.fixture_visible_source where id=$2)
  or ($1='general-review' and exists(select 1 from public.review_queue where id=$2 and status='pending'))
  or ($1='event-quality' and exists(select 1 from public.event_quality_issues where id=$2 and status='open'))
 then jsonb_build_object('id',$2) end
$$;
\ir :native_nonfixed_venue_functions
revoke all on function api_private.reconcile_event_no_fixed_venue(integer,boolean),
 api_private.reconcile_completed_venue_review_cases(uuid[]),api_private.reconcile_completed_record_cases(integer,boolean)
 from public,anon,authenticated;
grant execute on function api_private.reconcile_event_no_fixed_venue(integer,boolean),
 api_private.reconcile_completed_venue_review_cases(uuid[]),api_private.reconcile_completed_record_cases(integer,boolean) to service_role;
grant usage on schema api_private,auth to anon,authenticated,service_role;
insert into public.events(id,title,city_id) select fixture_id('event'||n),'Event '||n,fixture_id('city') from generate_series(1,14)n;
insert into public.review_queue(id,entity_id,created_at) select fixture_id('review'||n),fixture_id('event'||n),now()+make_interval(secs=>n) from generate_series(1,14)n;
update public.review_queue set details=jsonb_build_object('source','venue_quality_v2','resolution','no_precision_match',
 'ambiguous',true,'candidates','[]'::jsonb,'event_venue_name','Multiple venues');
insert into public.event_quality_issues(id,event_id) select fixture_id('issue'||n),fixture_id('event'||n) from generate_series(1,14)n where n<>2;
insert into public.event_quality_current(event_id) select id from public.events;
insert into public.content_revisions select 'events',id,'human',array['venue_name','address'] from public.events where id<>fixture_id('event14');
insert into public.admin_review_cases(id,item,members)
 select fixture_id('case'||n),jsonb_build_object('entity_id',fixture_id('event'||n),'entity_table','events','id',fixture_id('review'||n),'queue_type','general-review'),
 jsonb_build_array(jsonb_build_object('id',fixture_id('review'||n),'queue_type','general-review','meta',jsonb_build_object('review_type','venue_link_candidate')))
  ||case when n=2 then '[]'::jsonb else jsonb_build_array(jsonb_build_object('id',fixture_id('issue'||n),'queue_type','event-quality','meta',jsonb_build_object('issue_code','NAMED_VENUE_UNLINKED'))) end
 from generate_series(1,14)n;
update public.review_queue set details='{"manual_hold":true}' where id=fixture_id('review3');
update public.event_quality_issues set reviewed_by=fixture_id('reviewer') where id=fixture_id('issue4');
update public.events set venue_name='The Telegraph Building' where id=fixture_id('event5');
insert into public.venues(id,name,city_id) values(fixture_id('venue'),'The Telegraph Building',fixture_id('city'));
update public.events set venue_name='535 Means Street' where id=fixture_id('event7');
insert into public.event_quality_issues(id,event_id,issue_code) select fixture_id('other'||n),fixture_id('event'||n),'OTHER_ISSUE' from unnest(array[6,9])n;
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('id',fixture_id('other'||n),'queue_type','event-quality','meta',jsonb_build_object('issue_code','OTHER_ISSUE')))
 from unnest(array[6,9])n where id=fixture_id('case'||n);
update public.review_queue set status='resolved',resolved_at=now() where id in(select fixture_id('review'||n) from unnest(array[8,9,10])n);
update public.event_quality_issues set status='resolved',resolved_at=now() where id in(select fixture_id('issue'||n) from unnest(array[8,9,10])n);
insert into public.fixture_visible_source values(fixture_id('review10'));
update public.review_queue set resolved_by=fixture_id('reviewer') where id=fixture_id('review11');
update public.review_queue set details='{"manual_review_required":true}' where id=fixture_id('review12');
insert into public.admin_review_research_jobs values(fixture_id('case13'),'running',now()+interval '1 hour');
-- Human-created findings and proposed venue matches keep their historical hold.
insert into public.events(id,title,city_id) select fixture_id('event'||n),'Event '||n,fixture_id('city') from unnest(array[15,16])n;
insert into public.review_queue(id,entity_id,details)
 select fixture_id('review'||n),fixture_id('event'||n),case when n=15 then '{"source":"editor"}'::jsonb
 else jsonb_build_object('source','venue_quality_v2','resolution','no_precision_match','ambiguous',true,
  'candidates',jsonb_build_array(jsonb_build_object('venue_id',fixture_id('venue'))),'event_venue_name','Multiple venues') end
 from unnest(array[15,16])n;
insert into public.content_revisions select 'events',fixture_id('event'||n),'human',array['venue_name'] from unnest(array[15,16])n;
insert into public.admin_review_cases(id,item,members)
 select fixture_id('case'||n),jsonb_build_object('entity_id',fixture_id('event'||n),'entity_table','events','id',fixture_id('review'||n),'queue_type','general-review'),
 jsonb_build_array(jsonb_build_object('id',fixture_id('review'||n),'queue_type','general-review','meta',jsonb_build_object('review_type','venue_link_candidate')))
 from unnest(array[15,16])n;
create temp table before_events as select * from public.events;
create temp table before_revisions as select * from public.content_revisions;
create temp table before_reviews as select * from public.review_queue;
create temp table before_cases as select * from public.admin_review_cases;
do $$begin
 assert api_private.reconcile_event_no_fixed_venue(100,true)->>'review_rows'='1','Legacy historical edit veto not reproduced';
 assert (select bool_and(active) from public.admin_review_cases),'Legacy preview changed cases';
end$$;
\ir ../../migrations/99991797346985_review_nonfixed_venue_reconciliation.sql
do $checks$
declare r jsonb;n integer;
begin
 r:=api_private.reconcile_event_no_fixed_venue(100,true);
 assert r->>'review_rows'='4',format('New eligibility wrong: %s',r);
 assert (select count(*)=0 from public.admin_review_repairs),'Preview wrote audit';
 r:=api_private.reconcile_event_no_fixed_venue(100,false);
 assert r->>'review_rows'='4' and r->>'quality_issues'='3',format('Source closure wrong: %s',r);
 r:=api_private.reconcile_completed_record_cases(100,true);
 assert r#>>'{venue_cases,candidate_events}'='2' and r#>>'{venue_cases,cases_closed}'='0','Completed venue preview/recurring hook wrong';
 assert (select active from public.admin_review_cases where id=fixture_id('case8')),'Preview closed cached case';
 r:=api_private.reconcile_completed_record_cases(100,false);
 assert r#>>'{venue_cases,cases_closed}'='1',format('Completed case recovery failed: %s',r);
 foreach n in array array[1,2,8,14] loop
  assert (select not active from public.admin_review_cases where id=fixture_id('case'||n)),format('Case %s stayed active',n);
 end loop;
 foreach n in array array[3,4,5,6,7,9,10,11,12,13,15,16] loop
  assert (select active from public.admin_review_cases where id=fixture_id('case'||n)),format('Case %s closed incorrectly',n);
 end loop;
 assert not exists((select * from public.events except select * from before_events)
  union all(select * from before_events except select * from public.events)),'Event facts changed';
 assert not exists((select * from public.content_revisions except select * from before_revisions)
  union all(select * from before_revisions except select * from public.content_revisions)),'Human revision history changed';
 assert not exists(select 1 from public.admin_review_cases c join before_cases b using(id)
  where to_jsonb(c)-array['active','updated_at'] is distinct from to_jsonb(b)-array['active','updated_at']),'Case members/fingerprint changed';
 assert (select count(*)=4 from public.admin_review_repairs where reason='venue_findings_reconciled:v1'),'Missing exact case audit';
 foreach n in array array[3,4,5,7,11,12,13,15,16] loop
  assert (select to_jsonb(q)=to_jsonb(b) from public.review_queue q join before_reviews b using(id) where q.id=fixture_id('review'||n)),'Held source changed';
 end loop;
 assert api_private.reconcile_event_no_fixed_venue(100,false)->>'review_rows'='0','Source cleanup not idempotent';
 assert api_private.reconcile_completed_venue_cases(100,false)->>'cases_closed'='0','Case cleanup not idempotent';
 update public.admin_automations set enabled=false;
 assert api_private.reconcile_event_no_fixed_venue(100,false)->>'skipped'='paused';
 assert api_private.reconcile_completed_venue_cases(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 assert not has_function_privilege('authenticated','api_private.reconcile_completed_venue_cases(integer,boolean)','execute');
 assert not has_function_privilege('anon','api_private.reconcile_completed_venue_cases(integer,boolean)','execute');
 begin perform api_private.reconcile_completed_venue_cases(101,false);raise exception 'Invalid batch accepted';exception when raise_exception then assert sqlerrm='Invalid venue case batch';end;
end $checks$;
set local role service_role;
do $$begin assert api_private.reconcile_completed_venue_cases(100,false)->>'cases_closed'='0','Internal service role failed';end$$;
reset role;
select set_config('fixture.uid',fixture_id('reviewer')::text,true);
do $$begin
 begin perform api_private.reconcile_completed_venue_cases(100,false);raise exception 'User actor allowed';exception when raise_exception then assert sqlerrm='Internal actor required';end;
 raise notice 'Nonfixed venue reconciliation: legacy edit veto, source/case closure, full event/history invariants, explicit holds, real venues, mixed cases, source-view proof, preview, recurring hook, idempotence, pause and ACLs passed';
end$$;
rollback;
