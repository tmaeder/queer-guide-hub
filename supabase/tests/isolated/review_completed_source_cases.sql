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

alter table public.admin_review_cases add column case_key text unique;
create table public.unified_tags(id uuid primary key,name text,description text,long_description text,knowledge_published_at timestamptz,category text,usage_count integer default 0,
 is_sensitive boolean default true,is_adult boolean default true,human_reviewed boolean default false,
 status text default 'active',created_at timestamptz default now(),publication_role text default 'utility',
 seo_indexable boolean default false,source_review_status text default 'general_reference',
 restoration_review_required boolean default false,enrichment_status jsonb default '{}');
create table public.review_queue(id uuid primary key,entity_type text,entity_id uuid,status text,resolved_by uuid,details jsonb);
create index on public.review_queue(entity_type,entity_id);
create view public.admin_review_src_sensitive_tags with(security_invoker=true) as
 select id from public.unified_tags where status='active' and (is_sensitive or is_adult) and not coalesce(human_reviewed,false);
revoke all on public.admin_review_src_sensitive_tags from public,anon,authenticated;
insert into public.admin_review_sources values('sensitive-tags','admin_review_src_sensitive_tags',true);
insert into public.unified_tags(id,name) select fixture_id('visibility-tag'||n),'Visibility fixture '||n from generate_series(1,20)n;
insert into public.admin_review_cases(id,family,review_queue_type,case_key,item,members)
 select fixture_id('visibility-case'||n),'record','sensitive-tags','sensitive-tags:'||fixture_id('visibility-tag'||n),j,jsonb_build_array(j)
 from generate_series(1,20)n cross join lateral(select jsonb_build_object('queue_type','sensitive-tags',
  'id',fixture_id('visibility-tag'||n),'entity_id',fixture_id('visibility-tag'||n),'meta','{}'::jsonb,
  'risk_flags',jsonb_build_object('requires_confirm',true))j) fixture;
update public.unified_tags set source_review_status='complete' where id=fixture_id('visibility-tag2');
update public.unified_tags set publication_role='article' where id=fixture_id('visibility-tag3');
update public.unified_tags set source_review_status='required_missing' where id=fixture_id('visibility-tag4');
update public.unified_tags set restoration_review_required=true where id=fixture_id('visibility-tag5');
update public.unified_tags set enrichment_status='{"manual_hold":true}' where id=fixture_id('visibility-tag6');
update public.unified_tags set enrichment_status='{"force_review":false}' where id=fixture_id('visibility-tag7');
insert into public.review_queue values
 (fixture_id('visibility-hold'),'unified_tags',fixture_id('visibility-tag8'),'pending',null,'{"manual_hold":true}'),
 (fixture_id('visibility-reviewed'),'tag',fixture_id('visibility-tag9'),'resolved',fixture_id('reviewer'),'{}');
update public.admin_review_cases set item=jsonb_set(item,'{meta,manual_hold}','true') where id=fixture_id('visibility-case10');
update public.admin_review_cases set members=jsonb_set(members,'{0,meta,force_review}','true') where id=fixture_id('visibility-case11');
update public.admin_review_cases set item=jsonb_set(item,'{risk_flags,manual_hold}','true') where id=fixture_id('visibility-case12');
update public.unified_tags set source_review_status=null where id=fixture_id('visibility-tag13');
update public.unified_tags set seo_indexable=null where id=fixture_id('visibility-tag14');
update public.unified_tags set seo_indexable=true where id=fixture_id('visibility-tag15');
update public.unified_tags set enrichment_status='[]' where id=fixture_id('visibility-tag16');
update public.admin_review_cases set family='private' where id=fixture_id('visibility-case17');
update public.admin_review_cases set members=members||members where id=fixture_id('visibility-case18');
update public.unified_tags set publication_role=null where id=fixture_id('visibility-tag19');
update public.unified_tags set publication_role='entity_redirect' where id=fixture_id('visibility-tag20');
do $before_visibility$begin
 assert (select count(*)=20 from public.admin_review_src_sensitive_tags),'Ineligible utility visibility backlog not reproduced';
end $before_visibility$;
\ir ../../migrations/20261216091429_kinktionary_queue_replay_prerequisite.sql
create temp table hold_contract_before as select proowner,proacl,proconfig,prosrc
 from pg_proc where oid='api_private.review_tag_visibility_hold_flags(jsonb,jsonb)'::regprocedure;
\ir ../../migrations/99991797383866_review_utility_tag_visibility.sql
do $$begin
 assert(select row(p.proowner,p.proacl,p.proconfig,p.prosrc)=row(b.proowner,b.proacl,b.proconfig,b.prosrc)
  from pg_proc p cross join hold_contract_before b
  where p.oid='api_private.review_tag_visibility_hold_flags(jsonb,jsonb)'::regprocedure),'Replay changed hold contract';
end$$;
\ir ../../migrations/99991797413990_kinktionary_direct_publication_final_view.sql
do $visibility$
declare before_tags jsonb;before_holds jsonb;r jsonb;
begin
 select jsonb_agg(to_jsonb(t)order by id)into before_tags from public.unified_tags t;
 select jsonb_agg(to_jsonb(q)order by id)into before_holds from public.review_queue q;
 assert (select count(*)=16 from public.admin_review_src_sensitive_tags),'Article, explicit hold or unknown-state eligibility changed';
 assert not exists(select 1 from public.admin_review_src_sensitive_tags where id in(fixture_id('visibility-tag1'),fixture_id('visibility-tag2'))),
  'Known non-indexable utility vocabulary still asks for indexing';
 assert (select meta->>'publication_role'='article' from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag3'));
 assert (select meta->>'manual_hold'='true' from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag10')),
  'Source refresh would erase an explicit cached hold';
 update public.admin_review_cases c set item=to_jsonb(v)
 from public.admin_review_src_sensitive_tags v where c.id=fixture_id('visibility-case10') and v.id=fixture_id('visibility-tag10');
 assert (select meta->>'manual_hold'='true' from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag10'));
 r:=api_private.reconcile_completed_record_cases(2000,true);
 assert r->>'completed_cases'='2' and r->>'cases_closed'='0','Visibility preview includes a manual hold or group';
 assert api_private.reconcile_completed_record_cases(1,false)->>'cases_closed'='1','Visibility closure ignored batch bound';
 assert api_private.reconcile_completed_record_cases(2000,false)->>'cases_closed'='1';
 assert api_private.reconcile_completed_record_cases(2000,false)->>'cases_closed'='0','Visibility closure not idempotent';
 assert (select bool_and(not active)from public.admin_review_cases where id in(fixture_id('visibility-case1'),fixture_id('visibility-case2')));
 assert (select bool_and(active)from public.admin_review_cases where id in(select fixture_id('visibility-case'||n)from generate_series(3,20)n)),
  'Source, restoration, canonical/cached manual hold, private/grouped or unknown-state case closed';
 assert (select count(*)=2 from public.admin_review_repairs where reason='completed_source_case_reconciled:v1'
  and entity_id in(fixture_id('visibility-case1'),fixture_id('visibility-case2'))),'Visibility closure audit missing';
 assert before_tags=(select jsonb_agg(to_jsonb(t)order by id)from public.unified_tags t),'Visibility retirement changed tag content, indexing or human review';
 assert before_holds=(select jsonb_agg(to_jsonb(q)order by id)from public.review_queue q),'Visibility retirement changed manual holds';
 assert (select reloptions @>array['security_invoker=true']from pg_class where oid='public.admin_review_src_sensitive_tags'::regclass);
 assert not has_table_privilege('anon','public.admin_review_src_sensitive_tags','select');
 assert not has_table_privilege('authenticated','public.admin_review_src_sensitive_tags','select');
 assert not has_function_privilege('anon','api_private.review_tag_visibility_hold_flags(jsonb,jsonb)','execute');
 assert not has_function_privilege('authenticated','api_private.review_tag_visibility_hold_flags(jsonb,jsonb)','execute');
 assert has_function_privilege('service_role','api_private.review_tag_visibility_hold_flags(jsonb,jsonb)','execute');
 update public.unified_tags set publication_role='article' where id=fixture_id('visibility-tag1');
 assert (select meta->>'publication_role'='article' from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag1')),
  'Promotion to article did not restore visibility review with a changed role fingerprint';
 update public.unified_tags set enrichment_status='{}' where id=fixture_id('visibility-tag6');
 assert not exists(select 1 from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag6')),
  'Cleared canonical hold left non-indexable utility vocabulary stuck';
 raise notice 'Utility visibility: native source eligibility, source/restoration/canonical/cached hold preservation, false/malformed/unknown states, immutable tags/holds, private/grouped refusal, bounded audited closure, replay, role promotion and ACLs passed';
end $visibility$;
do $publication$
begin
 update public.unified_tags set description='Published summary',long_description='Published body',knowledge_published_at=now(),source_review_status='required_missing',
 enrichment_status=jsonb_build_object('kinktionary_direct_publication',jsonb_build_object('copy_hash',md5(E'Published summary\nPublished body'),'authorization','direct_user_authorization'),
 'kinktionary_research_20261216','{"final_evidence_check":{"passed":true}}'::jsonb) where id=fixture_id('visibility-tag3');
 assert not exists(select 1 from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag3')),'Explicit publication still queued';
 assert (select not human_reviewed and source_review_status='required_missing' from public.unified_tags where id=fixture_id('visibility-tag3')),'Publication cleared uncertainty or claimed human review';
 update public.unified_tags set long_description='Changed body' where id=fixture_id('visibility-tag3');
 assert exists(select 1 from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag3')),'Changed copy bypassed queue';
 update public.unified_tags set long_description='Published body',enrichment_status=enrichment_status||'{"manual_hold":true}'::jsonb where id=fixture_id('visibility-tag3');
 assert exists(select 1 from public.admin_review_src_sensitive_tags where id=fixture_id('visibility-tag3')),'Manual hold bypassed queue';
 update public.unified_tags set description=null,long_description=null,knowledge_published_at=null,enrichment_status='{}',source_review_status='general_reference' where id=fixture_id('visibility-tag3');
 raise notice 'Direct publication: exact copy exclusion, changed-copy requeue, manual holds and honest uncertainty/human-review flags passed';
end $publication$;

-- Match a real backlog shape: large cached descriptions, few explicit holds.
-- Commit first: HOT-updated rows make a new index unusable until its creating
-- transaction ends. The isolated runner discards this cluster afterward.
commit;
begin;
insert into public.unified_tags(id,name)
 select fixture_id('visibility-perf-tag'||n),'Synthetic utility '||n from generate_series(1,1708)n;
insert into public.admin_review_cases(id,family,review_queue_type,case_key,item,members)
 select fixture_id('visibility-perf-case'||n),'record','sensitive-tags','sensitive-tags:'||fixture_id('visibility-perf-tag'||n),j,jsonb_build_array(j)
 from generate_series(1,1708)n cross join lateral(select jsonb_build_object('queue_type','sensitive-tags',
  'id',fixture_id('visibility-perf-tag'||n),'meta',jsonb_build_object('description',repeat(md5(n::text),180)),
  'risk_flags',jsonb_build_object('requires_confirm',true))j) fixture;
analyze public.admin_review_cases;analyze public.unified_tags;analyze public.review_queue;
do $visibility_plan$
declare plan json;
begin
 execute 'explain(analyze,buffers,format json) select count(*) from public.admin_review_src_sensitive_tags' into plan;
 assert plan::text like '%admin_review_sensitive_tag_holds%', 'Visibility count decoded ordinary cached descriptions instead of using held-case index';
 assert (select count(*)=16 from public.admin_review_src_sensitive_tags), 'Synthetic utility backlog changed held-source eligibility';
 raise notice 'Utility visibility: 1708-row cached-description backlog uses held-case index, plan execution % ms',plan->0->>'Execution Time';
end $visibility_plan$;

create table public.ingestion_staging(id uuid primary key,source_name text,source_type text,entity_type text,target_table text,
 raw_data jsonb,normalized_data jsonb,enriched_data jsonb,classification_result jsonb,ai_validation_status text default 'needs_review',
 review_status text default 'pending_review',disposition text default 'pending',target_record_id uuid,dedup_match_id uuid,
 reviewed_by uuid,reviewed_at timestamptz,review_notes text default 'No independently verified event identity and date',
 created_at timestamptz default now(),updated_at timestamptz default now());
create table public.admin_review_automation_jobs(case_id uuid,fingerprint text,status text,lease_expires_at timestamptz);
create table api_private.review_grouped_snapshot_rows(source_id uuid,needs_human boolean,queue_type text);
create view public.source_staging as select id from public.ingestion_staging where review_status='pending_review' and disposition='pending';
insert into public.admin_review_sources values('staging','source_staging',true);
\ir ../../migrations/99991797528465_review_europlus_city_placeholders.sql

insert into public.ingestion_staging(id,source_name,source_type,entity_type,target_table,raw_data,normalized_data,created_at)
 select fixture_id('europlus-'||n),'europlus-fetish-calendar','europlus-fetish-calendar','event','events',
  '{"city":"Berlin","kind":"event","review_reasons":["Event title absent; source cell contains city only"]}',
  '{"location":{"city":"Berlin"},"dates":{"start":"2027-01-01"},"urls":["https://example.org/calendar"]}',
  case when n='visible' then now() else now()-interval '2 days' end
 from unnest(array['future','visible','named','other-feed','verified','reviewed','held','case-held','mixed','claimed','note']) n;
update public.ingestion_staging set normalized_data=normalized_data||'{"title":"Named event"}' where id=fixture_id('europlus-named');
update public.ingestion_staging set source_name='another-publisher' where id=fixture_id('europlus-other-feed');
update public.ingestion_staging set normalized_data=normalized_data||'{"linked_source_verification":{"status":"confirmed"}}'
 where id=fixture_id('europlus-verified');
update public.ingestion_staging set reviewed_at=now() where id=fixture_id('europlus-reviewed');
update public.ingestion_staging set enriched_data='{"metadata":{"manual_hold":true}}' where id=fixture_id('europlus-held');
update public.ingestion_staging set review_notes='Check organizer before disposition' where id=fixture_id('europlus-note');
insert into public.admin_review_cases(id,family,review_queue_type,case_key,item,members)
 select fixture_id('case-europlus-'||n),'record','staging','staging:'||fixture_id('europlus-'||n),item,
  case when n='mixed' then jsonb_build_array(item,'{"queue_type":"other"}'::jsonb) else jsonb_build_array(item) end
 from unnest(array['visible','case-held','mixed','claimed']) n
 cross join lateral (select jsonb_build_object('id',fixture_id('europlus-'||n),'queue_type','staging','risk','integrity',
  'meta',case when n='case-held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end) item) cases;
insert into public.admin_review_automation_jobs values(fixture_id('case-europlus-claimed'),'current','running',now()+interval '2 minutes');
insert into api_private.review_grouped_snapshot_rows values(fixture_id('europlus-visible'),true,'staging');
do $placeholders$
declare result jsonb;
begin
 result:=api_private.retire_europlus_city_placeholders(100,true);
 assert result->>'eligible'='2' and result->>'previously_visible'='1' and result->>'items_changed'='0',result::text;
 assert not exists(select 1 from public.ingestion_staging where review_status<>'pending_review');
 result:=api_private.retire_europlus_city_placeholders(1,false);
 assert result->>'items_changed'='1' and result->>'previously_visible'='1',result::text;
 assert (select disposition='rejected' and reviewed_by is null from public.ingestion_staging where id=fixture_id('europlus-visible'));
 assert (select previous_value->'raw_data'=next_value->'raw_data' and previous_value->'normalized_data'=next_value->'normalized_data'
  from public.admin_review_repairs where reason='europlus_city_only_capture:v1' and entity_id=fixture_id('europlus-visible'));
 assert (select not active from public.admin_review_cases where id=fixture_id('case-europlus-visible'));
 assert exists(select 1 from public.admin_review_repairs where entity_id=fixture_id('case-europlus-visible')
  and reason='europlus_city_only_case:v1' and next_value->>'active'='false');
 assert api_private.retire_europlus_city_placeholders(100,false)->>'items_changed'='1';
 assert api_private.retire_europlus_city_placeholders(100,false)->>'items_changed'='0';
 update public.ingestion_staging set normalized_data=normalized_data||'{"title":"New title only"}' where id=fixture_id('europlus-visible');
 assert (select disposition='rejected' from public.ingestion_staging where id=fixture_id('europlus-visible'));
 update public.ingestion_staging set raw_data=(raw_data-'review_reasons')||'{"name":"Confirmed title"}' where id=fixture_id('europlus-visible');
 assert (select review_status='pending_review' and disposition='pending' and reviewed_at is null and target_record_id is null
  and ai_validation_status='needs_review' from public.ingestion_staging where id=fixture_id('europlus-visible'));
 assert (select bool_and(review_status='pending_review') from public.ingestion_staging where id in
  (select fixture_id('europlus-'||n) from unnest(array['named','other-feed','verified','reviewed','held','case-held','mixed','claimed','note']) n));
 assert not has_function_privilege('authenticated','api_private.retire_europlus_city_placeholders(integer,boolean)','execute');
 assert (select schedule='*/5 * * * *' from cron.job where jobname='review_europlus_city_placeholders');
 raise notice 'Europlus city-only captures: visible cases first, reviewed and sourced rows protected, raw data retained, new named evidence reopens';
end $placeholders$;
rollback;
