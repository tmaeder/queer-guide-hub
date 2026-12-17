#!/usr/bin/env python3
"""Run the real Jev migrations and transaction refusal/rollback tests in isolated PostgreSQL."""
import os, subprocess, tempfile, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
PG=Path(os.environ.get('PG_BIN','/opt/homebrew/opt/postgresql@17/bin'))
schema="""
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema cron;
create function auth.uid()returns uuid language sql as $$select null::uuid$$;
create function auth.jwt()returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}')$$;
create function cron.schedule(text,text,text)returns bigint language sql as $$select 1::bigint$$;
create table admin_review_cases(id uuid primary key,fingerprint text,active boolean,item jsonb,members jsonb,created_at timestamptz default now(),family text,stage text default 'ready',case_key text,required_role text,updated_at timestamptz default now(),source_keys text[]);
create table admin_review_sources(queue_key text,view_name text,lock_table text,active boolean default true);
create table admin_review_research_jobs(case_id uuid,fingerprint text,outcome jsonb,status text,attempts integer,last_attempt_at timestamptz,next_attempt_at timestamptz);
create table admin_automations(slug text primary key,name text,description text,managed_by text,enabled boolean,trigger jsonb,schedule text,action jsonb,lifecycle_state text);
create table admin_review_decisions(queue_key text,item_id uuid,actor_id uuid not null,decision text,notes text);
create table entity_review_queue(id uuid,entity_type text,entity_id uuid,field text,proposed_value jsonb,confidence numeric,citations jsonb,status text);
create table review_field_registry(entity_type text,field text,active boolean);
create table events(id uuid primary key,title text,description text,event_type text,field_provenance jsonb default '{}',source_url text,city_id uuid,country_id uuid,venue_id uuid,venue_name text);
create table event_types(slug text primary key,name text,description text,is_active boolean);
insert into event_types values('social','Social','Social gatherings',true),('networking','Networking','Professional networking events',true),('community','Community','Community gatherings',true),('theater','Theater',null,true),('theatre','Old theatre',null,false),('bingo','Bingo',null,false);
create table cities(id uuid,name text);create table countries(id uuid,name text);
create table event_sources(id uuid,source_url text,payload jsonb,event_id uuid);
create table event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text default 'open');
create view triage_test as select id from event_quality_issues where status='open';
create function public._review_risk_blocked(text,text,uuid)returns boolean language sql as $$select false$$;
create function public.has_role_jwt(text)returns boolean language sql as $$select false$$;
create function public.decide_event_quality_issue(uuid,text,text)returns void language sql as $$update public.event_quality_issues set status=$2 where id=$1$$;
create function public.reconcile_admin_review_cases(text,uuid[])returns void language sql as $$select null::void$$;
insert into admin_review_sources values('event-quality','triage_test','event_quality_issues',true);
insert into events(id,title,description,event_type,field_provenance,source_url)values(md5('event')::uuid,'Example game night','Board games','other','{}','https://example.com/event');
insert into event_quality_issues values(md5('issue')::uuid,md5('event')::uuid,'CATEGORY_UNRESOLVED','open');
insert into admin_review_cases(id,fingerprint,active,item,members,created_at,family,stage)values(md5('case')::uuid,'fingerprint',true,jsonb_build_object('id',md5('issue')::uuid,'queue_type','event-quality','title','Example game night','entity_id',md5('event')::uuid,'entity_table','events','risk','integrity','meta',jsonb_build_object('issue_code','CATEGORY_UNRESOLVED')),'[]',now(),'record','ready');
"""
checks="""
update admin_automations set enabled=true where slug='review_jev';
create temp table claim as select public.claim_jev_review_jobs(1)j;
create temp table ctx as select public.get_jev_review_context(md5('case')::uuid,(j->0->>'lease_token')::uuid)c from claim;
create temp table result as select jsonb_build_object('evaluation',jsonb_build_object('model','jev-test','answers',jsonb_build_object(
'decision',jsonb_build_object('type','choice','choice','category_social','confidence',1,'probabilities',jsonb_build_object('category_social',1)),
'support_category_social',jsonb_build_object('type','choice','choice','supported','confidence',1,'probabilities',jsonb_build_object('supported',1)),
'support',jsonb_build_object('type','choice','choice','supported','confidence',1,'probabilities',jsonb_build_object('supported',1)),
'risk',jsonb_build_object('type','choice','choice','routine','confidence',1,'probabilities',jsonb_build_object('routine',1)))))r;
create temp table evidence as select jsonb_build_array(jsonb_build_object('url','https://example.com/event','retrieved_at',now(),'text',repeat('Verified board game event source ',10)))e;
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),true);
 if r->>'status'<>'preview' or exists(select 1 from events where event_type<>'other')or exists(select 1 from admin_review_automation_audit)then raise exception 'Dry run wrote: %',r;end if;
end $$;
update admin_review_automation_jobs set next_attempt_at=now();
update claim set j=public.claim_jev_review_jobs(1);
update ctx set c=public.get_jev_review_context(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim));
update events set description='Changed source';
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'stale' or exists(select 1 from events where event_type<>'other')then raise exception 'Stale wrote: %',r;end if;
end $$;
update claim set j=public.claim_jev_review_jobs(1);
update ctx set c=public.get_jev_review_context(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim));
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'applied' or not exists(select 1 from events where event_type='social')or(select count(*)from admin_review_automation_audit)<>1 or exists(select 1 from admin_review_decisions where actor_id is not null or actor_kind<>'automation')then raise exception 'Apply/audit failed: %',r;end if;
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'stale' or(select count(*)from admin_review_automation_audit)<>1 then raise exception 'Duplicate application';end if;
end $$;

-- Roll back a mutation if its source workflow fails to remove pending membership.
update admin_review_cases set active=true,members='[]',fingerprint='rollback-test'where id=md5('case')::uuid;
update event_quality_issues set status='open';update events set event_type='other';
update admin_review_automation_jobs set status='queued',next_attempt_at=now();
create or replace function public.decide_event_quality_issue(uuid,text,text)returns void language sql as $$select null::void$$;
update claim set j=public.claim_jev_review_jobs(1);
update ctx set c=public.get_jev_review_context(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim));
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'blocked'or exists(select 1 from events where event_type<>'other')or(select count(*)from admin_review_automation_audit)<>1 then raise exception 'Application failure did not roll back: %',r;end if;
end $$;
-- Pausing between claim and execution must refuse a previously authorized candidate.
update admin_review_automation_jobs set next_attempt_at=now();
update claim set j=public.claim_jev_review_jobs(1);
update ctx set c=public.get_jev_review_context(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim));
update admin_automations set enabled=false;
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('case')::uuid,(select(j->0->>'lease_token')::uuid from claim),(select c->>'input_hash'from ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'paused'or exists(select 1 from events where event_type<>'other')then raise exception 'Pause failed: %',r;end if;
end $$;

-- Protected/private contexts never export their payload; targeted claims respect pause and leases.
update admin_review_cases set item=item||jsonb_build_object('queue_type','group-requests','meta',jsonb_build_object('private_note','DO_NOT_EXPORT'));
do $$declare r jsonb;begin
 r:=api_private.jev_context(md5('case')::uuid);
 if r->>'blocker'<>'private_consent_or_moderation'or r::text like '%DO_NOT_EXPORT%'then raise exception 'Private payload escaped: %',r;end if;
 if public.claim_jev_review_job(md5('case')::uuid)<>'[]'then raise exception 'Targeted retry ignored pause';end if;
end $$;
update admin_automations set enabled=true;
do $$begin
 if jsonb_array_length(public.claim_jev_review_job(md5('case')::uuid))<>1 then raise exception 'Targeted retry failed';end if;
 if public.claim_jev_review_job(md5('case')::uuid)<>'[]'then raise exception 'Targeted retry stole a live lease';end if;
end $$;
-- Deny public invocations even with otherwise valid arguments.
set role authenticated;
do $$begin
 perform public.claim_jev_review_jobs(1);raise exception 'Authenticated accessed service function';
 exception when insufficient_privilege then null;end $$;
reset role;
"""
projection_checks="""
-- Projection must ignore non-object values without exporting scalar/array payloads.
do $$declare value jsonb; projected jsonb;begin
 foreach value in array array[null::jsonb,'null'::jsonb,'"DO_NOT_EXPORT"'::jsonb,'42'::jsonb,'true'::jsonb,'[{"email":"DO_NOT_EXPORT"}]'::jsonb]loop
  projected:=api_private.jev_public_record(value);
  if projected is not null then raise exception 'Non-object projection escaped: %',projected;end if;
 end loop;
 projected:=api_private.jev_public_record(jsonb_build_object('name','Public name','description',repeat('x',19000),'email','DO_NOT_EXPORT','reporter_id','DO_NOT_EXPORT','raw_data',jsonb_build_object('private','DO_NOT_EXPORT')));
 if projected->>'name' is distinct from 'Public name' or length(projected->>'description') is distinct from 18000 or projected::text like '%DO_NOT_EXPORT%'then
  raise exception 'Object projection changed its public allow-list or bounds: %',projected;
 end if;
end $$;

-- Production shape: normalized_data is an object, enriched_data is SQL NULL.
-- to_jsonb(row) represents that column as JSON null inside the staging context.
create table ingestion_staging(id uuid primary key,normalized_data jsonb,enriched_data jsonb,raw_data jsonb,review_status text default 'pending');
create function api_private.review_news_machine_outcome(jsonb)returns text language sql as $$select 'review'::text$$;
create view triage_staging_test as select id from ingestion_staging where review_status='pending';
insert into admin_review_sources values('staging','triage_staging_test','ingestion_staging',true);
insert into ingestion_staging(id,normalized_data,enriched_data,raw_data)values(md5('staging-source')::uuid,
 jsonb_build_object('title','Public staging event','description','Public source description','email','DO_NOT_EXPORT'),null,
 jsonb_build_object('private_note','DO_NOT_EXPORT'));
insert into admin_review_cases(id,fingerprint,active,item,members,family,stage)values(md5('staging-case')::uuid,'staging-fingerprint',true,
 jsonb_build_object('id',md5('staging-source')::uuid,'queue_type','staging','title','Public staging event','entity_table','news_articles','risk','integrity'),'[]','staging','research');
do $$declare ctx jsonb;begin
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if ctx#>>'{proposal,source_content,normalized,title}' is distinct from 'Public staging event'
 or ctx#>'{proposal,source_content,enriched}' is distinct from 'null'::jsonb
 or nullif(ctx->>'input_hash','')is null or ctx::text like '%DO_NOT_EXPORT%'then
  raise exception 'Nullable staging projection failed: %',ctx;
 end if;
end $$;
"""
url_projection_checks="""
do $$declare r jsonb;ctx jsonb;begin
 r:=api_private.jev_public_record(jsonb_build_object('urls',jsonb_build_array(
 'http://example.org/insecure','https://reader:DO_NOT_EXPORT@example.org','https://127.0.0.1/secret','https://host.internal/secret',
 jsonb_build_object('url','https://example.org/object','private','DO_NOT_EXPORT'),
 'https://example.org/a','https://example.org/b','https://example.org/c','https://example.org/d','https://example.org/e'),
 'email','DO_NOT_EXPORT'));
 if r->'urls' is distinct from '["https://example.org/a","https://example.org/b","https://example.org/c","https://example.org/d"]'::jsonb
 or r::text like '%DO_NOT_EXPORT%' then raise exception 'Normalized URL bounds/privacy failed: %',r;end if;
 update ingestion_staging set normalized_data=normalized_data||jsonb_build_object('urls',jsonb_build_array('https://example.org/source'))where id=md5('staging-source')::uuid;
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if ctx#>'{proposal,source_content,normalized,urls}' is distinct from '["https://example.org/source"]'::jsonb then
 raise exception 'Normalized source URL did not reach staging context: %',ctx;end if;
end $$;
"""
source_guard_checks="""
alter table ingestion_staging add column source_name text default 'rss-news',add column entity_type text default 'news_article';
"""
source_guard_assertions="""
do $$declare ctx jsonb;public_hash text;source text;begin
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if ctx->>'blocker' is not null or ctx#>>'{proposal,source_content,normalized,title}' is distinct from 'Public staging event' then
  raise exception 'Authorized public staging context regressed';end if;
 public_hash:=ctx->>'input_hash';
 foreach source in array array['community-submissions','csv-upload','unknown-new-adapter','',null::text]loop
  update ingestion_staging set source_name=source where id=md5('staging-source')::uuid;
  ctx:=api_private.jev_context(md5('staging-case')::uuid);
  if ctx->>'blocker' is distinct from 'source_not_authorized' or ctx->'proposal'<>'null'::jsonb
   or ctx->'record'<>'null'::jsonb or ctx->'related'<>'{}'::jsonb or ctx->'urls'<>'[]'::jsonb
   or ctx->'candidates'<>'[]'::jsonb or ctx->>'input_hash'=public_hash or ctx::text like '%Public source description%' then
   raise exception 'Unapproved source escaped or retained a stale apply hash';end if;
 end loop;
 update ingestion_staging set source_name='rss-news',entity_type='event'where id=md5('staging-source')::uuid;
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if ctx->>'blocker' is distinct from 'source_not_authorized' then raise exception 'Cross-entity source reuse escaped';end if;
 update ingestion_staging set source_name='qcal',entity_type='event'where id=md5('staging-source')::uuid;
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if ctx->>'blocker' is not null then raise exception 'Verified public event adapter blocked';end if;
 if api_private.jev_staging_source_allowed('ohmyfantasy','marketplace') is distinct from true
 or api_private.jev_staging_source_allowed('ohmyfantasy','news_article') is distinct from false
 or api_private.jev_staging_source_allowed(null,'marketplace') is distinct from false
 or api_private.jev_staging_source_allowed('gaybasel','venue') is distinct from true
 or api_private.jev_staging_source_allowed('qcal','venue') is distinct from false then
  raise exception 'Public adapter/entity truth table failed';end if;
end $$;
set role authenticated;
do $$begin
 perform api_private.jev_staging_source_allowed('rss-news','news_article');
 raise exception 'Public role accessed source authorization helper';exception when insufficient_privilege then null;end $$;
reset role;
"""
milestone_integrity_checks="""
create table milestones(id uuid primary key,title text,description text,last_verified_at timestamptz);
create table milestone_review_queue(id uuid primary key,milestone_id uuid,field text,proposed_value jsonb,status text,reviewer_id uuid,reviewed_at timestamptz,reviewer_note text);
create view triage_milestone_test as select id from milestone_review_queue where status='open';
insert into admin_review_sources values('milestone-review','triage_milestone_test','milestone_review_queue',true);
insert into milestones values(md5('historical-fact')::uuid,'Example gathering','The first gathering possibly took place in 1920.','2026-10-01T12:00:00Z');
insert into milestone_review_queue values(md5('historical-proposal')::uuid,md5('historical-fact')::uuid,'description','{"issues":["uncertainty_language"]}','open',null,null,null);
insert into admin_review_cases(id,fingerprint,active,item,members,family,stage)values(md5('historical-case')::uuid,'historical-fingerprint',true,
 jsonb_build_object('id',md5('historical-proposal')::uuid,'queue_type','milestone-review','title','Historical detector','entity_id',md5('historical-fact')::uuid,'entity_table','milestones'),'[]','milestone-review','ready');
do $$declare c admin_review_cases;ctx jsonb;k jsonb;begin
 select * into c from admin_review_cases where id=md5('historical-case')::uuid;
 ctx:=api_private.jev_context(c.id);
 select x into k from jsonb_array_elements(ctx->'candidates')x where x#>>'{payload,integrity_rule}'='uncertainty_without_replacement';
 if k is null then raise exception 'Actual context omitted structural historical rejection';end if;
 perform api_private.jev_apply(c,k,ctx,'Structural detector rejection; no historical assertions verified');
 if (select last_verified_at from milestones where id=md5('historical-fact')::uuid) is distinct from '2026-10-01T12:00:00Z'::timestamptz
 or (select description from milestones where id=md5('historical-fact')::uuid) is distinct from 'The first gathering possibly took place in 1920.'
 or (select status from milestone_review_queue where id=md5('historical-proposal')::uuid) is distinct from 'rejected' then
  raise exception 'Structural rejection changed historical text/verification or failed to close only the invalid proposal';end if;
 -- Ordinary proposal rejection keeps its existing invalidation behavior. Even
 -- a forged structural label cannot bypass the exact proposal-shape condition.
 update milestone_review_queue set status='open',proposed_value='{"issues":["uncertainty_language","contradictory_evidence"]}'where id=md5('historical-proposal')::uuid;
 ctx:=api_private.jev_context(c.id);
 select x into k from jsonb_array_elements(ctx->'candidates')x where x->>'action'='reject';
 k:=jsonb_set(k,'{payload}','{"integrity_rule":"uncertainty_without_replacement"}');
 perform api_private.jev_apply(c,k,ctx,'Ordinary factual rejection');
 if (select last_verified_at from milestones where id=md5('historical-fact')::uuid) is not null then
  raise exception 'Ordinary rejection incorrectly gained structural preservation';end if;
end $$;
"""
staging_catalog_checks="""
update ingestion_staging set source_name='rss-news',entity_type='news_article',enriched_data='{}'where id=md5('staging-source')::uuid;
do $$declare ctx jsonb;begin
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if exists(select 1 from jsonb_array_elements(ctx->'candidates')x where x->>'action'='approve')then
  raise exception 'Ungated staging was offered an impossible approval';end if;
end $$;
update ingestion_staging set enriched_data='{"quality_status":"passed","auto_publish":true,"auto_publish_blocked_reasons":[],"quality_decision":{"confidence":0.98,"relevanceScore":0.95,"qualityScoreAfter":0.9,"needsManualReview":false,"isRelevant":true,"isSatire":false,"isAdvertorial":false}}'
 where id=md5('staging-source')::uuid;
do $$declare ctx jsonb;begin
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if jsonb_array_length(ctx->'candidates')<>2 or
  (select count(distinct x->>'id') from jsonb_array_elements(ctx->'candidates')x)<>2 or
  (select count(*) from jsonb_array_elements(ctx->'candidates')x where x->>'action'='approve')<>1 then
  raise exception 'Passing native gate must expose one unique approval';end if;
end $$;
update ingestion_staging set enriched_data=jsonb_set(enriched_data,'{quality_decision,needsManualReview}','true')where id=md5('staging-source')::uuid;
do $$declare ctx jsonb;begin
 ctx:=api_private.jev_context(md5('staging-case')::uuid);
 if exists(select 1 from jsonb_array_elements(ctx->'candidates')x where x->>'action'='approve')then
  raise exception 'Manual-review gate was bypassed by candidate construction';end if;
end $$;
"""
programme_setup="""
alter table ingestion_staging add column source_type text,add column target_table text,
 add column disposition text,add column target_record_id uuid,add column reviewed_by uuid,
 add column reviewed_at timestamptz,add column review_notes text;
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create temp table programme_fixtures(label text primary key);
insert into programme_fixtures select unnest(array['eligible','held','reviewed','wrong_entity','stale','running','http','canonical','notes','wrong_target','wrong_adapter']);
insert into ingestion_staging(id,source_name,source_type,entity_type,target_table,review_status,disposition,normalized_data,enriched_data)
 select md5('programme:'||label)::uuid,'festival-programme','festival-programme','event','events','pending_review','pending',
 '{"title":"Public programme event","description":"Public programme description","website":"https://example.org/programme","email":"DO_NOT_EXPORT"}','{}'
 from programme_fixtures;
insert into admin_review_cases(id,fingerprint,active,item,members,family)
 select md5('programme-case:'||label)::uuid,'programme-'||label,true,
 jsonb_build_object('queue_type','staging','id',md5('programme:'||label)::uuid,'entity_table','events'),'[]','record' from programme_fixtures;
insert into admin_review_automation_jobs(case_id,fingerprint,status,outcome)
 select md5('programme-case:'||label)::uuid,'programme-'||label,'blocked','{"reason":"source_not_authorized"}' from programme_fixtures;
update ingestion_staging set enriched_data='{"metadata":{"manual_hold":false}}' where id=md5('programme:held')::uuid;
update ingestion_staging set reviewed_by=md5('editor')::uuid where id=md5('programme:reviewed')::uuid;
update ingestion_staging set entity_type='venue' where id=md5('programme:wrong_entity')::uuid;
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{website}','"http://example.org/programme"') where id=md5('programme:http')::uuid;
update ingestion_staging set target_record_id=md5('event')::uuid where id=md5('programme:canonical')::uuid;
update ingestion_staging set review_notes='Retain for review' where id=md5('programme:notes')::uuid;
update ingestion_staging set target_table='venues' where id=md5('programme:wrong_target')::uuid;
update ingestion_staging set source_type='community-submissions' where id=md5('programme:wrong_adapter')::uuid;
update admin_review_automation_jobs set fingerprint='previous' where case_id=md5('programme-case:stale')::uuid;
update admin_review_automation_jobs set status='running' where case_id=md5('programme-case:running')::uuid;
create temp table programme_before as select * from ingestion_staging;
do $$begin
 assert api_private.jev_context(md5('programme-case:eligible')::uuid)->>'blocker'='source_not_authorized';
end$$;
"""
programme_checks="""
do $$declare ctx jsonb;kind text;begin
 assert api_private.jev_staging_source_allowed('festival-programme','event');
 foreach kind in array array['venue','marketplace','news_article','organization','personality',null] loop
  assert not api_private.jev_staging_source_allowed('festival-programme',kind),'Cross-entity programme authorization';
 end loop;
 assert not api_private.jev_staging_source_allowed('community-submissions','event');
 assert not has_function_privilege('authenticated','api_private.jev_staging_source_allowed(text,text)','execute');
 ctx:=api_private.jev_context(md5('programme-case:eligible')::uuid);
 assert ctx->>'blocker' is null and ctx#>>'{proposal,source_content,normalized,title}'='Public programme event';
 assert ctx::text not like '%DO_NOT_EXPORT%','Private staging field exported';
 assert not exists(select 1 from jsonb_array_elements(ctx->'candidates')x where x->>'action'='approve'),'Publication gate waived';
 assert api_private.review_news_machine_outcome('{}') is null,'Native publication gate changed';
 assert (select count(*) from admin_review_automation_jobs where case_id in(select md5('programme-case:'||label)::uuid from programme_fixtures) and status='queued')=1;
 assert (select status='queued' and outcome#>>'{previous_outcome,reason}'='source_not_authorized' from admin_review_automation_jobs where case_id=md5('programme-case:eligible')::uuid);
 assert (select count(*) from admin_review_repairs where reason='public_festival_programme_retry:v1')=1;
 assert not exists((select * from programme_before except select * from ingestion_staging) union all (select * from ingestion_staging except select * from programme_before)),'Source record or hold changed';
 raise notice 'Public festival programmes: event-only scope, native public projection, unchanged publication gate, one audited retry, ten exclusions, immutable staging rows and ACLs passed';
end$$;
"""
category_catalog_checks="""
insert into events(id,title,description,event_type,source_url)values(md5('category-event')::uuid,'Professional networking','Meet business owners','other','https://example.com/networking');
insert into event_quality_issues values(md5('category-issue')::uuid,md5('category-event')::uuid,'CATEGORY_UNRESOLVED','open');
insert into admin_review_cases(id,fingerprint,active,item,members,family,stage)values(md5('category-case')::uuid,'category-fingerprint',true,
 jsonb_build_object('id',md5('category-issue')::uuid,'queue_type','event-quality','title','Professional networking','entity_id',md5('category-event')::uuid,'entity_table','events','risk','integrity','meta',jsonb_build_object('issue_code','CATEGORY_UNRESOLVED')),'[]','record','ready');
do $$declare ctx jsonb;old_hash text;begin
 ctx:=api_private.jev_context(md5('category-case')::uuid);
 if (select jsonb_agg(x#>>'{payload,event_type}'order by n)from jsonb_array_elements(ctx->'candidates')with ordinality a(x,n))
  is distinct from '["community","networking","social","theater"]'::jsonb then raise exception 'Active taxonomy/order mismatch: %',ctx->'candidates';end if;
 if not exists(select 1 from jsonb_array_elements(ctx->'candidates')x where x->>'id'='category_networking'and x->>'explanation'like '%Professional networking events%')then raise exception 'Managed category description missing';end if;
 old_hash:=ctx->>'input_hash';
 if api_private.jev_context(md5('category-case')::uuid)->>'input_hash'is distinct from old_hash then raise exception 'Unchanged catalogue hash unstable';end if;
 insert into event_types values('new-category','New managed category','New description',true);
 ctx:=api_private.jev_context(md5('category-case')::uuid);
 if ctx->>'input_hash'=old_hash or not exists(select 1 from jsonb_array_elements(ctx->'candidates')x where x->>'id'='category_new-category')then raise exception 'New managed category absent or stale hash retained';end if;
 old_hash:=ctx->>'input_hash';update event_types set description='Revised meaning'where slug='networking';
 if api_private.jev_context(md5('category-case')::uuid)->>'input_hash'=old_hash then raise exception 'Changed category wording retained hash';end if;
end $$;
-- A formerly supported choice cannot apply after its managed term is disabled.
update admin_automations set enabled=true where slug='review_jev';
create temp table category_claim as select public.claim_jev_review_job(md5('category-case')::uuid)j;
create temp table category_ctx as select public.get_jev_review_context(md5('category-case')::uuid,(j->0->>'lease_token')::uuid)c from category_claim;
update event_types set is_active=false where slug='social';
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job(md5('category-case')::uuid,(select(j->0->>'lease_token')::uuid from category_claim),
 (select c->>'input_hash'from category_ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'stale'or(select event_type from events where id=md5('category-event')::uuid)<>'other'then raise exception 'Stale taxonomy decision applied: %',r;end if;
 update event_types set is_active=false;
 if api_private.jev_context(md5('category-case')::uuid)->'candidates'<>'[]'::jsonb then raise exception 'Empty taxonomy invented candidates';end if;
 update admin_review_cases set item=item||jsonb_build_object('queue_type','group-requests','meta',jsonb_build_object('private_note','DO_NOT_EXPORT'))where id=md5('category-case')::uuid;
 r:=api_private.jev_context(md5('category-case')::uuid);
 if r->>'blocker'<>'private_consent_or_moderation'or r::text like '%DO_NOT_EXPORT%'then raise exception 'Private context changed';end if;
end $$;
do $$begin
 if exists(select 1 from category_function_before b join pg_proc p on p.oid=b.oid
  where row(p.proowner,p.proacl,p.prosecdef,p.proconfig)is distinct from row(b.proowner,b.proacl,b.prosecdef,b.proconfig))then raise exception 'Function privilege/configuration changed';end if;
end $$;
"""
captured_schema="""
create or replace function public.decide_event_quality_issue(uuid,text,text)returns void language sql as $$update public.event_quality_issues set status=$2 where id=$1$$;
create schema extensions;create extension pgcrypto with schema extensions;
alter table events add column start_date timestamptz,add column end_date timestamptz,add column data_source text,
 add column external_id text,add column duplicate_of_id uuid;
alter table countries add column code text;
alter table event_sources add column source_slug text,add column source_entity_id text,add column payload_hash text,
 add column last_seen_at timestamptz default now();
alter table event_quality_issues add column reviewed_by uuid,add column reviewed_at timestamptz,
 add column resolution text,add column evidence jsonb default '{}';
create table content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
insert into countries values('20000000-0000-4000-8000-000000000001','United States','US');
insert into events(id,title,description,event_type,country_id,start_date,end_date,data_source,external_id)
 select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Game evening','Generated summary is not source evidence','other',
 '20000000-0000-4000-8000-000000000001','2026-12-20T06:00:00Z','2026-12-20T07:00:00Z','outxout','event/captured-'||n from generate_series(1,24)n;
insert into event_quality_issues(id,event_id,issue_code)select id,id,'CATEGORY_UNRESOLVED'from events where data_source='outxout';
insert into event_sources(id,event_id,source_url,source_slug,source_entity_id,payload)
 select id,id,'https://outxout.com/'||external_id,'outxout',external_id,
 jsonb_build_object('raw',jsonb_build_object('event_id',id,'event_slug',split_part(external_id,'/',2),'event_display_name',title,
 'description','Join the board game evening for tabletop games and conversation.','start_date',start_date,'end_date',end_date),
 'normalized',jsonb_build_object('sourceId',external_id,'title',title,'start_date',start_date,'end_date',end_date,
 'location',jsonb_build_object('country','US'),'metadata',jsonb_build_object('url','https://outxout.com/'||external_id,'source','outxout','source_native_id',id)))
 from events where data_source='outxout';
create temp table capture_valid_before as select * from event_sources where source_slug='outxout';
update event_sources set payload=jsonb_set(payload,'{raw,event_display_name}','"Wrong"')where id='10000000-0000-4000-8000-000000000002';
update event_sources set payload=jsonb_set(payload,'{normalized,title}','"Wrong"')where id='10000000-0000-4000-8000-000000000003';
update event_sources set source_entity_id='event/wrong'where id='10000000-0000-4000-8000-000000000004';
update event_sources set source_url='https://untrusted.example/event/captured-5'where id='10000000-0000-4000-8000-000000000005';
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,source_native_id}','"wrong"')where id='10000000-0000-4000-8000-000000000007';
update event_sources set payload=jsonb_set(payload,'{raw,start_date}','"2027-12-20T06:00:00Z"')where id='10000000-0000-4000-8000-000000000008';
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"invalid"')where id='10000000-0000-4000-8000-000000000009';
update event_sources set payload=jsonb_set(payload,'{raw,end_date}','"2027-12-20T07:00:00Z"')where id='10000000-0000-4000-8000-000000000010';
update event_sources set payload=jsonb_set(payload,'{normalized,location,country}','"CA"')where id='10000000-0000-4000-8000-000000000011';
update events set field_provenance='{"event_type":{"source":"human"}}'where id='10000000-0000-4000-8000-000000000012';
insert into content_revisions values('events','10000000-0000-4000-8000-000000000013','human',array['title']);
update event_quality_issues set evidence='{"manual_hold":true}'where id='10000000-0000-4000-8000-000000000014';
update event_quality_issues set reviewed_by='20000000-0000-4000-8000-000000000001'where id='10000000-0000-4000-8000-000000000015';
update event_quality_issues set resolution='Retain other'where id='10000000-0000-4000-8000-000000000016';
update events set duplicate_of_id='10000000-0000-4000-8000-000000000001'where id='10000000-0000-4000-8000-000000000017';
insert into event_sources(id,event_id,source_slug)values('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000018','qcal');
update event_sources set payload=jsonb_set(payload,'{raw,description}',to_jsonb(repeat('x',18001)))where id='10000000-0000-4000-8000-000000000019';
update event_sources set payload=jsonb_set(payload,'{raw,description}','"Short"')where id='10000000-0000-4000-8000-000000000020';
update events set start_date=null where id='10000000-0000-4000-8000-000000000021';
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,url}','"https://outxout.com/event/wrong"')where id='10000000-0000-4000-8000-000000000022';
update event_sources set payload=jsonb_set(payload,'{raw,event_id}','"invalid"')where id='10000000-0000-4000-8000-000000000023';
update event_sources set payload=jsonb_set(payload,'{normalized,sourceId}','"wrong"')where id='10000000-0000-4000-8000-000000000024';
update event_sources set payload_hash=encode(extensions.digest(payload::text,'sha256'),'hex')where source_slug='outxout';
update event_sources set payload_hash=repeat('a',64)where id='10000000-0000-4000-8000-000000000006';
"""
captured_checks="""
do $$begin
 if (select count(*)from events where api_private.jev_captured_category_source(id)is not null)<>1
 then raise exception 'Invalid captured identity, date, hash or protected review accepted';end if;
 if has_function_privilege('anon','api_private.jev_captured_category_source(uuid,boolean)','EXECUTE')
  or has_function_privilege('authenticated','api_private.jev_captured_category_source(uuid,boolean)','EXECUTE')
 then raise exception 'Private capture helper exposed';end if;
end$$;
insert into admin_review_cases(id,fingerprint,active,item,members,family)
 values('10000000-0000-4000-8000-000000000001','captured-category',true,
 jsonb_build_object('id','10000000-0000-4000-8000-000000000001','queue_type','event-quality','title','Game evening',
 'entity_id','10000000-0000-4000-8000-000000000001','entity_table','events','meta',jsonb_build_object('issue_code','CATEGORY_UNRESOLVED')),'[]','record');
update event_types set is_active=true where slug='social';
create temp table captured_ctx as select api_private.jev_context('10000000-0000-4000-8000-000000000001')c;
do $$begin
 if (select c#>>'{related,category_source,description}'from captured_ctx)not like 'Join the board game%'
 then raise exception 'Native context lost qualified source prose';end if;
end$$;
update event_sources set payload=jsonb_set(payload,'{raw,description}','"Changed source programme with different activities and sufficient publisher text."')where id='10000000-0000-4000-8000-000000000001';
update event_sources set payload_hash=encode(extensions.digest(payload::text,'sha256'),'hex')where id='10000000-0000-4000-8000-000000000001';
do $$begin
 if api_private.jev_context('10000000-0000-4000-8000-000000000001')->>'input_hash'=(select c->>'input_hash'from captured_ctx)
 then raise exception 'Source content changed without changing native input hash';end if;
end$$;
update event_sources s set payload=b.payload,payload_hash=encode(extensions.digest(b.payload::text,'sha256'),'hex')from capture_valid_before b where s.id=b.id and s.id='10000000-0000-4000-8000-000000000001';
create temp table captured_claim as select public.claim_jev_review_job('10000000-0000-4000-8000-000000000001')j;
update captured_ctx set c=public.get_jev_review_context('10000000-0000-4000-8000-000000000001',(select(j->0->>'lease_token')::uuid from captured_claim));
update event_sources set payload=jsonb_set(payload,'{raw,description}','"Changed programme after model review with different activities in publisher text."')where id='10000000-0000-4000-8000-000000000001';
update event_sources set payload_hash=encode(extensions.digest(payload::text,'sha256'),'hex')where id='10000000-0000-4000-8000-000000000001';
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job('10000000-0000-4000-8000-000000000001',(select(j->0->>'lease_token')::uuid from captured_claim),
 (select c->>'input_hash'from captured_ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'stale' or (select event_type from events where id='10000000-0000-4000-8000-000000000001')<>'other'
 then raise exception 'Stale captured source applied %',r;end if;
end$$;
update event_sources s set payload=b.payload,payload_hash=encode(extensions.digest(b.payload::text,'sha256'),'hex')from capture_valid_before b where s.id=b.id and s.id='10000000-0000-4000-8000-000000000001';
update admin_review_automation_jobs set next_attempt_at=now()where case_id='10000000-0000-4000-8000-000000000001';
update captured_claim set j=public.claim_jev_review_job('10000000-0000-4000-8000-000000000001');
update captured_ctx set c=public.get_jev_review_context('10000000-0000-4000-8000-000000000001',(select(j->0->>'lease_token')::uuid from captured_claim));
do $$declare r jsonb;begin
 r:=public.finish_jev_review_job('10000000-0000-4000-8000-000000000001',(select(j->0->>'lease_token')::uuid from captured_claim),
 (select c->>'input_hash'from captured_ctx),(select result.r from result),(select e from evidence),false);
 if r->>'status'<>'applied' or (select event_type from events where id='10000000-0000-4000-8000-000000000001')<>'social'
 then raise exception 'Qualified category failed native apply %',r;end if;
 if not exists(select 1 from admin_review_automation_audit where case_id='10000000-0000-4000-8000-000000000001')
 then raise exception 'Missing native machine audit';end if;
 if exists(select 1 from category_function_before b join pg_proc p on p.oid=b.oid
  where row(p.proowner,p.proacl,p.prosecdef,p.proconfig)is distinct from row(b.proowner,b.proacl,b.prosecdef,b.proconfig))
 then raise exception 'Capture integration changed native security configuration';end if;
end$$;
"""

reconciliation_checks = """
do $test$
declare
 resolved_id uuid := md5('resolved worklist member')::uuid;
 remaining_id uuid := md5('remaining worklist member')::uuid;
 grouped_case_id uuid := md5('grouped reconciliation case')::uuid;
 other_case_id uuid := md5('same id other queue case')::uuid;
 resolved_member jsonb := jsonb_build_object('id',resolved_id,'queue_type','event-quality');
 remaining_member jsonb := jsonb_build_object('id',remaining_id,'queue_type','unregistered-queue');
 other_member jsonb := jsonb_build_object('id',resolved_id,'queue_type','unregistered-queue');
begin
 insert into public.admin_review_cases(id,fingerprint,active,item,members) values
  (grouped_case_id,'before',true,resolved_member,jsonb_build_array(resolved_member,remaining_member)),
  (other_case_id,'untouched',true,other_member,jsonb_build_array(other_member));

 perform api_private.jev_reconcile('event-quality',array[resolved_id]);
 if not exists (
  select 1 from public.admin_review_cases
  where id=grouped_case_id and active and members=jsonb_build_array(remaining_member)
   and item=remaining_member and fingerprint=md5(members::text)
 ) then raise exception 'Reconciliation failed to preserve remaining grouped members'; end if;
 if not exists (
  select 1 from public.admin_review_cases where id=other_case_id and fingerprint='untouched'
 ) then raise exception 'Reconciliation changed a matching ID in another queue'; end if;
end
$test$;
"""

with tempfile.TemporaryDirectory(prefix='jev-review-pg-')as tmp:
 data=Path(tmp)/'data';sock=Path(tmp)/'sock';sock.mkdir()
 subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale'],check=True,stdout=subprocess.DEVNULL)
 subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-l',str(Path(tmp)/'pg.log'),'-o',f'-k {sock} -p 55439 -h ""','-w','start'],check=True,stdout=subprocess.DEVNULL)
 try:
  sql=schema+(ROOT/'supabase/migrations/99991793212707_jev_review_automation.sql').read_text()+(ROOT/'supabase/migrations/99991793212905_jev_review_runtime_guards.sql').read_text()+(ROOT/'supabase/migrations/99991793213334_jev_proposal_integrity_decisions.sql').read_text()+(ROOT/'supabase/migrations/99991793213540_jev_review_targeted_retry.sql').read_text()+(ROOT/'supabase/migrations/99991793213979_jev_review_operational_visibility.sql').read_text()+(ROOT/'supabase/migrations/99991793222393_jev_research_projection_json_shapes.sql').read_text()+checks+projection_checks
  sql+=(ROOT/'supabase/migrations/20261029214157_jev_normalized_source_urls.sql').read_text()+url_projection_checks
  guard=(ROOT/'supabase/migrations/20261030060527_jev_review_public_source_guard.sql').read_text()
  sql+=source_guard_checks+guard+guard+source_guard_assertions
  integrity_fix=(ROOT/'supabase/migrations/20261030062311_jev_integrity_preserve_milestone_verification.sql').read_text()
  sql+=integrity_fix+integrity_fix+milestone_integrity_checks
  catalog_fix=(ROOT/'supabase/migrations/20261030074741_jev_staging_permitted_candidates.sql').read_text()
  sql+=catalog_fix+catalog_fix+(ROOT/'supabase/tests/fixtures/jev_news_machine_outcome_baseline.sql').read_text()+staging_catalog_checks
  sql+=programme_setup+(ROOT/'supabase/migrations/20261215164719_review_festival_programme_automation.sql').read_text()+programme_checks
  category_fix=(ROOT/'supabase/migrations/20261118142359_use_active_review_event_categories.sql').read_text()
  sql+="create temp table category_function_before as select oid,proowner,proacl,prosecdef,proconfig from pg_proc where oid='api_private.jev_context(uuid,boolean)'::regprocedure;"
  sql+=category_fix+category_fix+category_catalog_checks
  sql+=captured_schema+(ROOT/'supabase/migrations/99991796062706_review_captured_category_sources.sql').read_text()+captured_checks
  sql+='\n\\ir '+str(ROOT/'supabase/tests/isolated/review_venue_evidence_candidates.sql')+'\n'
  sql+='BEGIN;\n'+(ROOT/'supabase/migrations/99991797505250_index_review_case_reconciliation.sql').read_text()+reconciliation_checks+'COMMIT;\n'
  command=[str(PG/'psql'),'-X','-v','ON_ERROR_STOP=1','-h',str(sock),'-p','55439','postgres']
  subprocess.run(command,input=sql,text=True,check=True,stdout=subprocess.DEVNULL)
  subprocess.run(command,input="update events set event_type='other',field_provenance='{}'where id='10000000-0000-4000-8000-000000000001';update event_quality_issues set status='open'where id='10000000-0000-4000-8000-000000000001';",text=True,check=True,stdout=subprocess.DEVNULL)
  holder=subprocess.Popen(command+['-c',"set application_name='qg-capture-lock-test';begin;select api_private.jev_captured_category_source('10000000-0000-4000-8000-000000000001',true);select pg_sleep(3);rollback;"],text=True,stdout=subprocess.DEVNULL)
  try:
   for _ in range(40):
    locked=subprocess.check_output(command+['-Atc',"select exists(select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='qg-capture-lock-test'and l.relation='event_sources'::regclass and l.mode='RowShareLock'and l.granted)"],text=True).strip()
    if locked=='t':break
    time.sleep(.05)
   else:raise AssertionError('Native captured-source lock not acquired')
   writer=subprocess.run(command+['-c',"set lock_timeout='300ms';update event_sources set payload_hash=payload_hash where id='10000000-0000-4000-8000-000000000001';"],text=True,capture_output=True)
   assert writer.returncode!=0 and 'lock timeout'in writer.stderr,'Concurrent source writer bypassed native capture lock'
  finally:holder.wait(timeout=10)
 finally:subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: migration, source-backed apply, dry run, stale source refusal, duplicate refusal, atomic rollback, pause, machine audit, service permissions, JSON shape/privacy projection, nullable staging context, public adapter/entity authorization, active category catalogue, taxonomy-change refusal, identity-bound category captures, protected holds and stale-input hash refusal')
