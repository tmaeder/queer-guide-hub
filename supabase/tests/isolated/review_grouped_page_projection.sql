-- The original grouped reader remains the reference for full response equality.
select set_config('test.role','admin',false);
select public.reset_groups();
insert into public.admin_review_sources values
 ('staging','test_staging',true,'admin'),('dedup-review','test_dedup',true,'moderator');

alter table public.admin_review_cases
 add column review_queue_type text generated always as (item->>'queue_type') stored,
 add column review_staging_id uuid generated always as (case when item->>'queue_type'='staging' then (item->>'id')::uuid end) stored,
 add column review_member_count integer generated always as (jsonb_array_length(members)) stored,
 add column review_risk text generated always as (read_risk) stored,
 add column review_confidence numeric generated always as (read_confidence) stored;

create table public.dedup_review_queue(id uuid primary key,status text);
create table public.ingestion_staging(id uuid primary key,review_status text,disposition text default 'pending');
create view public.triage_src_staging as
 select id from public.ingestion_staging where review_status='pending_review' and disposition='pending';
create table public.admin_review_automation_jobs(
 case_id uuid primary key,fingerprint text,policy_version text,status text,attempts integer,
 outcome jsonb,updated_at timestamptz default now(),next_attempt_at timestamptz default now(),
 review_block_reason text generated always as (outcome->>'reason') stored
);
create table public.admin_review_research_jobs(
 case_id uuid primary key,fingerprint text,status text,attempts integer,outcome jsonb,last_attempt_at timestamptz,
 next_attempt_at timestamptz default now(),
 review_decision_ready boolean generated always as ((outcome->>'decision_ready')='true') stored
);
create function api_private.review_job_reason_needs_input(text,integer,text)
returns boolean language sql immutable
return api_private.review_job_needs_input($1,$2,jsonb_build_object('reason',$3));
create or replace function api_private.admin_review_needs_human(text[],jsonb,text,text,boolean)
returns boolean language sql immutable as $$
 select $4<>'research' and (coalesce($5,false) or $3='safety' or coalesce($2->'risk_flags'?'namesake',false))
$$;

-- NATIVE_STAGE_VIEW

insert into public.ingestion_staging values (public.id('staging'), 'pending_review');
insert into public.dedup_review_queue values (public.id('dedup'), 'open');
insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,active,created_at,updated_at,source_keys,read_risk,read_confidence)
select public.id(q),q,'record','ready','admin',item,jsonb_build_array(item),'cached',true,now()-interval '2 days',now(),
 array[q],'safety',0.2
from unnest(array['staging','dedup-review']) q
cross join lateral (select jsonb_build_object('id',public.id(case when q='dedup-review' then 'dedup' else q end),
 'queue_type',q,'title','Source '||q,'risk_flags',jsonb_build_object('namesake',true)) item) i;

insert into public.admin_review_automation_jobs(case_id,fingerprint,policy_version,status,attempts,outcome)
 select id,'cached','jev-review-v1','blocked',1,'{"reason":"protected_review"}'
 from public.admin_review_cases where item->>'id'=public.id('a')::text;
insert into public.admin_review_research_jobs(case_id,fingerprint,status,attempts,outcome)
 select id,'cached','blocked',4,'{}'
 from public.admin_review_cases where item->>'id'=public.id('b')::text;

do $reference$
begin
 execute replace(pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  'api_private.get_admin_review_grouped_worklist(', 'api_private.reference_grouped_worklist(');
end
$reference$;

-- KEY_MIGRATION
-- FAST_PAGE_MIGRATION

alter table public.admin_automations add column name text,add column description text,add column managed_by text,
 add column trigger jsonb,add column action jsonb,add column schedule text,add column can_run_now boolean,add column can_dry_run boolean;
create schema cron;
create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
create function public.admin_automation_effective_command(text,text) returns text language sql as $$select $2$$;
-- GROUPED_SNAPSHOT_MIGRATION
-- INDEXED_LANDING_MIGRATION

create function public.compare_projected_pages() returns void language plpgsql as $fn$
declare staff_role text; args record; expected jsonb; actual jsonb;
begin
 foreach staff_role in array array['admin','moderator','editor'] loop
  perform set_config('test.role',staff_role,true);
  for args in
   select queue,term,scope,sorting,p from
    unnest(array[null::text,'tags','staging','dedup-review','unknown']) queue
    cross join unnest(array[null::text,'Be','Dance','Club','%_','unmatched']) term
    cross join unnest(array['human','ready','research','blocked']) scope
    cross join unnest(array['priority','age','confidence']) sorting
    cross join generate_series(1,2) p
  loop
   expected:=api_private.reference_grouped_worklist(case when args.queue is not null then array[args.queue] end,args.term,args.scope,args.sorting,args.p,1);
   actual:=public.get_admin_review_grouped_worklist(case when args.queue is not null then array[args.queue] end,args.term,args.scope,args.sorting,args.p,1);
   if expected is distinct from actual then
    raise exception 'Grouped projection differs for role %, filters %: expected %, got %',staff_role,args,expected,actual;
   end if;
  end loop;
 end loop;
end
$fn$;

select public.compare_projected_pages();
select api_private.refresh_review_grouped_snapshot();
do $snapshot$
begin
 if not exists(select 1 from api_private.review_grouped_snapshot_rows where spec->>'kind'='tags')
    or not exists(select 1 from api_private.review_grouped_snapshot_state where landing_totals is not null)
    or has_table_privilege('authenticated','api_private.review_grouped_snapshot_rows','select')
    or has_function_privilege('authenticated','api_private.refresh_review_grouped_snapshot()','execute')
    or has_function_privilege('authenticated','api_private.get_admin_review_grouped_landing(text[],jsonb,integer,integer)','execute') then
  raise exception 'Snapshot was not populated or is publicly accessible';
 end if;
end $snapshot$;
select public.compare_projected_pages();
update public.ingestion_staging set disposition='committed';
update public.dedup_review_queue set status='closed';
update public.admin_review_automation_jobs set status='running',outcome='{}';
update public.admin_review_research_jobs set fingerprint='superseded',status='queued',outcome='{"decision_ready":true}';
update public.admin_review_cases set updated_at=now(),read_risk='integrity' where item->>'id'=public.id('a')::text;
select public.compare_projected_pages();
select api_private.refresh_review_grouped_snapshot();
select public.compare_projected_pages();
update public.ingestion_staging set disposition='pending';
update public.dedup_review_queue set status='open';
select public.compare_projected_pages();
select api_private.refresh_review_grouped_snapshot();
select public.compare_projected_pages();
update public.ingestion_staging set disposition='committed';
update public.dedup_review_queue set status='closed';

select set_config('test.role','admin',false);
do $details$
declare id uuid:=public.group_id('tags');
begin
 if (select count(*) from api_private.review_proposal_group_worklist(id))<>1
  or public.get_admin_review_group_details(id)->>'fingerprint' is null then
  raise exception 'Indexed group lookup did not return its complete group';
 end if;
end
$details$;
delete from public.admin_review_automation_jobs;
delete from public.admin_review_research_jobs;
update public.admin_review_cases set active=false where item->>'id'=public.id('b')::text;
select public.compare_projected_pages();
update public.admin_review_cases set item=jsonb_set(item,'{entity_id}',to_jsonb(public.id('moved-event')))
 where item->>'id'=public.id('a')::text;
select public.compare_projected_pages();
update public.admin_review_sources set active=false where queue_key='tags';
select public.compare_projected_pages();
select api_private.refresh_review_grouped_snapshot();
select public.compare_projected_pages();
update public.admin_review_sources set active=true where queue_key='tags';
select api_private.refresh_review_grouped_snapshot();

-- The source closes before the case exists, but commits after the refresh.
create extension if not exists dblink;
insert into public.ingestion_staging(id,review_status)
 values (public.id('landing-source-race'),'pending_review');
select dblink_connect('landing_source',format('host=%L port=%L dbname=%L',
 current_setting('unix_socket_directories'),current_setting('port'),current_database()));
select dblink_exec('landing_source','begin');
select dblink_exec('landing_source',$sql$
 update public.ingestion_staging set disposition='committed' where id=public.id('landing-source-race')
$sql$);
insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,
 active,created_at,updated_at,source_keys,read_risk,read_confidence)
select public.id('landing-source-race'),'landing-source-race','record','ready','admin',item,
 jsonb_build_array(item),'fixture',true,now(),now(),array['staging'],'safety',0.5
from (select jsonb_build_object('id',public.id('landing-source-race'),'queue_type','staging','title','Race case') item) f;
select api_private.refresh_review_grouped_snapshot();
do $$begin
 if not exists(select 1 from api_private.review_grouped_snapshot_rows where id=public.id('landing-source-race')) then
  raise exception 'The refresh did not prepare the concurrently activated case';
 end if;
end$$;
select dblink_exec('landing_source','commit');
select dblink_disconnect('landing_source');
do $$declare scope text;begin
 foreach scope in array array['human','ready'] loop
  if public.get_admin_review_grouped_worklist(null,null,scope,'priority',1,50)
     is distinct from api_private.reference_grouped_worklist(null,null,scope,'priority',1,50) then
   raise exception 'Concurrent source closure left a stale case in scope %',scope;
  end if;
 end loop;
end$$;
select api_private.refresh_review_grouped_snapshot();
do $$begin
 if exists(select 1 from api_private.review_grouped_snapshot_rows where id=public.id('landing-source-race')) then
  raise exception 'Refresh did not remove the concurrently closed source';
 end if;
end$$;

-- Keep fixture history large enough to exercise the same grouped reader shape under backlog.
begin;
insert into public.ingestion_staging(id,review_status)
 select public.id('backlog:'||n),'pending_review' from generate_series(1,9000) n;
insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,active,created_at,updated_at,source_keys,read_risk,read_confidence)
 select public.id('backlog:'||n),'backlog:'||n,'record','ready','editor',item,jsonb_build_array(item),'cached',true,now(),now(),
        array[q],'routine',0.5
 from generate_series(1,12000) n
 cross join lateral (select case when n<=9000 then 'staging' else 'tags' end q) s
 cross join lateral (select jsonb_build_object('id',public.id('backlog:'||n),'queue_type',q,'title','Backlog '||n,
   'entity_table','events','entity_id',public.id('backlog event:'||(n/5)), 'meta',jsonb_build_object('tag_id',public.id('tag-a'))) item) i;
insert into public.admin_review_automation_jobs(case_id,fingerprint,policy_version,status,attempts,outcome)
 select public.id('history:'||n),'cached','jev-review-v1','queued',0,'{}'::jsonb from generate_series(1,100000) n
 union all
 select public.id('backlog:'||n),'cached','jev-review-v1','blocked',3,'{"reason":"protected_review"}'::jsonb
 from generate_series(9001,12000) n;
analyze api_private.review_worklist_case_keys;
analyze api_private.review_worklist_jev_keys;
analyze api_private.review_worklist_research_keys;
delete from api_private.review_grouped_snapshot_state;
select api_private.refresh_review_grouped_snapshot();
analyze api_private.review_grouped_snapshot_rows;
set local statement_timeout='5s';
do $page$
declare before_at timestamptz:=clock_timestamp(); result jsonb;
begin
 result:=public.get_admin_review_grouped_worklist(null,null,'human','priority',1,50);
 if jsonb_array_length(result->'items')<>50 or result->'items'->0->>'queue_type'<>'review-group'
    or (result->>'total')::integer<599 then
  raise exception 'Backlog read did not return a full grouped page';
 end if;
 raise notice 'Prepared grouped page: % ms over 12000 cases and 100000 historical jobs',
  round(extract(epoch from clock_timestamp()-before_at)*1000);
 insert into api_private.review_grouped_snapshot_changes(case_id,group_id)
 select c.id,md5('review-group:'||(c.spec->>'key'))::uuid
 from api_private.review_worklist_case_keys c
 where c.active and c.queue_type in ('staging','dedup-review','tags')
 order by c.id
 limit 200;
 if public.get_admin_review_grouped_worklist(null,null,'human','priority',1,50) is distinct from result then
  raise exception 'Incremental liveness checks changed the grouped page';
 end if;
end
$page$;
rollback;
