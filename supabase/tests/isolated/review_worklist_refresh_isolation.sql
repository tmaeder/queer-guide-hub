\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema cron;
create schema extensions;
create extension unaccent with schema extensions;
create extension pg_trgm with schema extensions;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create table public.admin_automations(slug text primary key,name text,description text,managed_by text,enabled boolean,trigger jsonb,
 schedule text,action jsonb,lifecycle_state text,updated_at timestamptz default now(),last_run_at timestamptz,last_run_status text);
insert into public.admin_automations(slug,enabled) values('review_worklist_refresh',true);
create table public.admin_review_sources(queue_key text,label text,risk text,public_impact boolean,sla_hours integer,can_reopen boolean,min_role text,view_name text,active boolean);
create table public.admin_review_finding_codes(queue_key text,subtitle_match text);
create table public.fixture_source(id uuid primary key,queue_type text,entity_table text,entity_id uuid,created_at timestamptz default now(),
 meta jsonb default '{}',risk_flags jsonb default '{}',subtitle text default 'open',title text default 'Fixture');
create view public.source_items as select * from public.fixture_source;
insert into public.admin_review_sources values('fixture','Fixture','integrity',true,168,false,'admin','source_items',true);
create table public.admin_review_cases(id uuid primary key,case_key text,family text,stage text,required_role text,item jsonb,members jsonb,
 fingerprint text,active boolean,created_at timestamptz,updated_at timestamptz);
create table public.admin_review_research_jobs(case_id uuid primary key,fingerprint text,status text default 'queued',attempts integer default 0,
 next_attempt_at timestamptz default now(),lease_token uuid,lease_expires_at timestamptz,outcome jsonb default '{}',updated_at timestamptz default now());
create table public.events(id uuid primary key,venue_name text,venue_id uuid,city_id uuid,country_id uuid,website text,ticket_url text);
create table public.cities(id uuid primary key,wikidata_qid text,field_provenance jsonb);
create table public.organizations(id uuid primary key,website text,primary_venue_id uuid,city_id uuid,country_id uuid,duplicate_of_id uuid,roles text[],linkage_disposition text);
create table public.marketplace_brands(id uuid primary key,website text,organization_id uuid);
create function public.review_case_family(jsonb) returns text language sql immutable as $$select coalesce($1#>>'{meta,family}','record')$$;
create function public.review_case_key(jsonb) returns text language sql immutable as $$select coalesce($1#>>'{meta,case_key}',$1->>'id')$$;
create function api_private.review_venue_catalogue_context(uuid,uuid,text) returns jsonb language sql as $$select '[]'::jsonb$$;
create table public.maintenance_calls(kind text,batch integer);
create function public.repair_admin_review_mechanical(integer,boolean) returns jsonb language plpgsql as $$begin
 if current_setting('fixture.fail_maintenance',true)='true' then raise exception 'Fixture evidence timeout';end if;
 insert into public.maintenance_calls values('mechanical',$1);return '{}';end$$;
create function public.process_admin_review_local_research(integer) returns jsonb language plpgsql as $$begin
 insert into public.maintenance_calls values('research',$1);return '{}';end$$;
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin
 insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;return 1;end$$;
create function public.admin_automation_effective_command(text,text) returns text language sql as $$select $2$$;
\ir ../../migrations/99991797263200_review_worklist_refresh_isolation.sql
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function public.dedup_despace(p text) returns text language sql immutable parallel safe as $$
 select pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p,''))),'[^a-z0-9]','','g')$$;
create table public.venues(id uuid primary key,name text,address text,website text,latitude double precision,longitude double precision,
 city_id uuid,country_id uuid,duplicate_of_id uuid,closed_at timestamptz);
insert into public.venues
 select fixture_id('venue'||n),case n%4 when 0 then 'Café-Étoile' when 1 then 'CAFE ETOILE' when 2 then 'Café Étoile Club' else 'Different place' end,
 'Fixture street','https://fixture.invalid',47,8,fixture_id(case n when 17 then 'other-city' else 'city' end),
 fixture_id(case n when 18 then 'other-country' else 'country' end),case n when 19 then fixture_id('merged') end,
 case n when 20 then now() end from generate_series(1,20)n;
create table public.venue_context_expected as
 select q.name,(select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]') from (
  select v.id,v.name,v.address,v.website,v.latitude,v.longitude from public.venues v
  where v.city_id=fixture_id('city') and v.country_id=fixture_id('country') and v.duplicate_of_id is null and v.closed_at is null
   and (public.dedup_despace(v.name)=public.dedup_despace(q.name) or extensions.similarity(v.name,q.name)>=0.80)
  order by (public.dedup_despace(v.name)=public.dedup_despace(q.name)) desc,extensions.similarity(v.name,q.name) desc,v.id limit 6
 )v) result from unnest(array['Café-Étoile','CAFE ETOILE','Café Étoile Club','Different place','missing',null])q(name);
\ir ../../migrations/99991797263201_review_venue_context_lookup.sql
\ir ../../migrations/99991797263202_review_venue_context_batch.sql
\ir ../../migrations/99991797263203_review_case_classification_once.sql
\ir ../../migrations/99991797263204_review_research_bulk_enqueue.sql
\ir ../../migrations/99991797263401_review_translation_policy_fingerprint.sql
insert into public.fixture_source(id,queue_type,entity_table,entity_id,meta)
 select fixture_id(n::text),'fixture',case n when 4 then 'organizations' else 'events' end,fixture_id(n::text),
 jsonb_build_object('family',case n when 2 then 'venue' when 3 then 'city_identity' when 4 then 'business_link' else 'record' end,
 'case_key',case when n in(5,6) then 'grouped' else n::text end) from generate_series(1,6)n;
insert into public.events values(fixture_id('2'),'Café-Étoile',null,fixture_id('city'),fixture_id('country'),'https://fixture.invalid',null);
update public.fixture_source set queue_type='ai-suggestions',meta=meta||'{"suggestion_type":"translation","field":"description"}' where id=fixture_id('1');
insert into public.cities values(fixture_id('3'),'Q123','{}');
insert into public.organizations values(fixture_id('4'),'https://fixture.invalid',null,null,null,null,array['community'],'pending');
do $test$
declare r jsonb; original_sources jsonb; original_fingerprint text; original_case jsonb;
begin
 assert not exists(select 1 from public.venue_context_expected e where e.result is distinct from
  api_private.review_venue_catalogue_context(fixture_id('city'),fixture_id('country'),e.name)),
  'Catalogue proof changed: normalization, similarity, limits, eligibility or ordering differ';
 select jsonb_agg(to_jsonb(s) order by id) into original_sources from public.fixture_source s;
 perform set_config('fixture.fail_maintenance','true',true);
 r:=public.refresh_admin_review_worklist();
 assert r->>'cases'='5', 'Grouped source cases lost';
 assert (select c.fingerprint=md5(jsonb_build_array(jsonb_build_object('queue',s.queue_type,'id',s.id,'meta',s.meta#-'{details,observed_at}',
  'context',jsonb_build_object('translation_policy','description_fidelity:v1')))::text)
  from public.admin_review_cases c join public.fixture_source s on s.id=fixture_id('1') where c.case_key='1'),
  'New fidelity policy did not refresh legacy translation fingerprint';
 assert (select c.fingerprint=md5(jsonb_build_array(jsonb_build_object('queue',s.queue_type,'id',s.id,'meta',s.meta#-'{details,observed_at}',
  'context',jsonb_build_object('venue_name',e.venue_name,'venue_id',e.venue_id,'city_id',e.city_id,'country_id',e.country_id,
   'catalogue_candidates',api_private.review_venue_catalogue_context(e.city_id,e.country_id,e.venue_name),'website',e.website,'ticket_url',e.ticket_url)))::text)
  from public.admin_review_cases c join public.fixture_source s on s.id=fixture_id('2') join public.events e on e.id=s.entity_id where c.case_key='2'),
  'Batched catalogue changed native fingerprint or candidate payload';
 assert (select jsonb_array_length(members)=2 from public.admin_review_cases where case_key='grouped');
 assert (select count(*) from public.admin_review_research_jobs)=3, 'Research jobs not queued';
 assert not exists(select 1 from public.maintenance_calls), 'Snapshot still coupled to evidence work';
 select fingerprint into original_fingerprint from public.admin_review_cases where case_key='4';
 perform public.refresh_admin_review_worklist();
 assert original_fingerprint=(select fingerprint from public.admin_review_cases where case_key='4'), 'Unchanged context churned fingerprint';
 update public.organizations set roles=array['venue'] where id=fixture_id('4');
 perform public.refresh_admin_review_worklist();
 assert original_fingerprint<>(select fingerprint from public.admin_review_cases where case_key='4'), 'Role change did not refresh research';
 select fingerprint into original_fingerprint from public.admin_review_cases where case_key='4';
 update public.organizations set linkage_disposition='standalone' where id=fixture_id('4');
 perform public.refresh_admin_review_worklist();
 assert original_fingerprint<>(select fingerprint from public.admin_review_cases where case_key='4'), 'Link disposition change ignored';
 assert (select j.fingerprint=c.fingerprint from public.admin_review_cases c join public.admin_review_research_jobs j on j.case_id=c.id where c.case_key='4'),
  'Changed context did not immediately enqueue current research';
 update public.admin_review_research_jobs set status='blocked',attempts=3,outcome='{"manual_hold":true}' where case_id=(select id from public.admin_review_cases where case_key='4');
 update public.admin_review_cases set item=item||'{"display_only":true}' where case_key='4';
 assert (select status='blocked' and attempts=3 and outcome='{"manual_hold":true}'::jsonb from public.admin_review_research_jobs where case_id=(select id from public.admin_review_cases where case_key='4')),
  'Unchanged fingerprint erased research outcome';
 update public.admin_review_cases set fingerprint='new-evidence' where case_key='4';
 assert (select status='queued' and attempts=0 and outcome='{}'::jsonb and fingerprint='new-evidence' from public.admin_review_research_jobs where case_id=(select id from public.admin_review_cases where case_key='4')),
  'Direct case update did not refresh research';
 assert original_sources=(select jsonb_agg(to_jsonb(s) order by id) from public.fixture_source s), 'Refresh changed source records';
 delete from public.fixture_source where id=fixture_id('1');
 perform public.refresh_admin_review_worklist();
 assert not(select active from public.admin_review_cases where case_key='1'), 'Completed case not retired';
 assert (select active from public.admin_review_cases where case_key='2'), 'Open source case hidden';
 update public.admin_automations set enabled=false where slug='review_worklist_refresh';
 assert public.refresh_admin_review_worklist()->>'skipped'='paused', 'Manual refresh pause ignored';
 perform set_config('fixture.fail_maintenance','false',true);
 perform api_private.run_review_local_maintenance();
 assert (select batch=25 from public.maintenance_calls where kind='mechanical');
 assert (select batch=10 from public.maintenance_calls where kind='research');
 truncate public.maintenance_calls;
 update public.admin_automations set enabled=false where slug='review_local_maintenance';
 assert api_private.run_review_local_maintenance()->>'skipped'='paused';
 assert not exists(select 1 from public.maintenance_calls);
 assert (select schedule='4-59/15 * * * *' from cron.job where jobname='review_local_maintenance');
 assert not has_function_privilege('authenticated','api_private.run_review_local_maintenance()','execute');
 assert not has_function_privilege('anon','api_private.run_review_local_maintenance()','execute');
 raise notice 'Worklist isolation: failing maintenance cannot block snapshot; grouping, source immutability, job fingerprints, live closure, policy changes, pauses, bounded recurring work and ACLs passed';
end $test$;
insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,active,created_at,updated_at)
 select fixture_id('bulk'||n),'bulk'||n,'venue','research','admin','{}','[]','initial',true,now(),now() from generate_series(1,100)n;
do $bulk$ begin
 assert (select count(*) from public.admin_review_research_jobs j join public.admin_review_cases c on c.id=j.case_id where c.case_key like 'bulk%')=100;
 update public.admin_review_research_jobs j set status='blocked',attempts=3 from public.admin_review_cases c where c.id=j.case_id and c.case_key like 'bulk%';
 update public.admin_review_cases set fingerprint='changed' where case_key like 'bulk%';
 assert (select count(*) from public.admin_review_research_jobs j join public.admin_review_cases c on c.id=j.case_id
  where c.case_key like 'bulk%' and j.fingerprint='changed' and j.status='queued' and j.attempts=0)=100, 'Bulk statement failed to enqueue changed fingerprints';
end $bulk$;
update public.admin_automations set schedule='12 * * * *',lifecycle_state='active',
 action='{"command":"select public.refresh_admin_review_worklist()"}' where slug='review_worklist_refresh';
\ir ../../migrations/99991797263205_review_refresh_schedule_rearm.sql
do $pause$ begin assert not exists(select 1 from cron.job where jobname='review_worklist_refresh'), 'Paused refresh rearmed';end $pause$;
update public.admin_automations set enabled=true where slug='review_worklist_refresh';
\ir ../../migrations/99991797263205_review_refresh_schedule_rearm.sql
do $resume$ begin assert (select schedule='12 * * * *' from cron.job where jobname='review_worklist_refresh'), 'Enabled verified refresh not armed';end $resume$;

create table public.tag_suggestions(id uuid primary key,source text,status text,metadata jsonb);
insert into public.tag_suggestions values(fixture_id('restored-tag-proposal'),'entity-tag-rules-v1','pending','{}');
insert into public.fixture_source(id,queue_type,entity_table,entity_id,meta)
 values(fixture_id('restored-tag-proposal'),'tags','venues',fixture_id('restored-venue'),'{"family":"record","case_key":"restored-tag-proposal"}');
select public.refresh_admin_review_worklist();
create temp table tag_lifecycle_before as select id,fingerprint from public.admin_review_cases where case_key='restored-tag-proposal';
create table public.admin_review_automation_jobs(case_id uuid primary key,fingerprint text,policy_version text default 'jev-review-v1',
 status text default 'queued',attempts integer default 0,next_attempt_at timestamptz default now(),
 lease_token uuid,lease_expires_at timestamptz,outcome jsonb default '{}',updated_at timestamptz default now(),
 review_block_reason text generated always as (outcome->>'reason') stored);
create table api_private.review_source_verification_leases(case_id uuid,fingerprint text,lease_expires_at timestamptz);
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,attempts,outcome)
 select id,fingerprint,'blocked',3,'{"reason":"protected_review","cached_decision":"must_not_replay"}' from tag_lifecycle_before;
insert into public.admin_automations(slug,enabled) values('review_jev',true);
\ir :archived_tag_context_policy
do $tag_lifecycle$
declare original text;first_context text;first_lease uuid;claimed jsonb;
begin
 select fingerprint into original from tag_lifecycle_before;
 perform public.refresh_admin_review_worklist();
 assert original=(select fingerprint from public.admin_review_cases where case_key='restored-tag-proposal'), 'Unmarked source churned fingerprint';
 update public.admin_review_cases set active=false where case_key<>'restored-tag-proposal';
 assert public.claim_jev_review_jobs(1)='[]'::jsonb, 'Unchanged protected job was retried';
 update public.tag_suggestions set metadata=jsonb_build_object('review_lifecycle',jsonb_build_object(
  'policy','archived_tag_proposal:v1','reopened_at',clock_timestamp(),'human_reviewed',false))
  where id=fixture_id('restored-tag-proposal');
 perform public.refresh_admin_review_worklist();
 select fingerprint into first_context from public.admin_review_cases where case_key='restored-tag-proposal';
 assert first_context<>original, 'Restored source retained blocked fingerprint';
 update public.admin_review_cases set active=false where case_key<>'restored-tag-proposal';
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1;
 first_lease:=(claimed->0->>'lease_token')::uuid;
 assert (select status='running' and attempts=1 and outcome='{}'::jsonb and fingerprint=first_context
  from public.admin_review_automation_jobs where case_id=(select id from tag_lifecycle_before)), 'Fresh claim reused stale outcome or attempt count';
 perform public.refresh_admin_review_worklist();
 assert first_context=(select fingerprint from public.admin_review_cases where case_key='restored-tag-proposal');
 assert (select status='running' and attempts=1 and lease_token=first_lease from public.admin_review_automation_jobs where case_id=(select id from tag_lifecycle_before)),
  'Unchanged refresh disturbed live lease';
 update public.tag_suggestions set metadata=jsonb_build_object('review_lifecycle',jsonb_build_object(
  'policy','archived_tag_proposal:v1','reopened_at',clock_timestamp(),'human_reviewed',false))
  where id=fixture_id('restored-tag-proposal');
 perform public.refresh_admin_review_worklist();
 assert first_context<>(select fingerprint from public.admin_review_cases where case_key='restored-tag-proposal'), 'Second restoration reused old fingerprint';
 update public.admin_review_cases set active=false where case_key<>'restored-tag-proposal';
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1 and (claimed->0->>'lease_token')::uuid<>first_lease, 'Restoration kept stale execution lease';
 assert not has_function_privilege('authenticated','api_private.tag_proposal_lifecycle_context(uuid)','execute');
 assert not has_function_privilege('anon','api_private.tag_proposal_lifecycle_context(uuid)','execute');
 raise notice 'Archived source lifecycle: real worklist and scheduled claim preserve unchanged blockers, reset restored fingerprints/outcomes/attempts, keep stable live leases and refuse stale leases after repeated restoration';
end $tag_lifecycle$;

-- Due retries must advance even while new proposals keep arriving.
create temp table claim_security_before as
 select proowner,proacl,proconfig,prosecdef from pg_proc where oid='public.claim_jev_review_jobs(integer)'::regprocedure;
\ir ../../migrations/99991797442290_review_oldest_due_retries.sql
alter table public.admin_review_cases
 add column review_queue_type text generated always as (item->>'queue_type') stored,
 add column review_confidence numeric generated always as ((item->>'confidence_score')::numeric) stored;
\ir ../../migrations/20261217101319_bound_review_approval_job_claim.sql
\ir ../../migrations/99991797491923_review_worker_bounded_claims.sql
do $claim_security$
begin
 assert (select row(p.proowner,p.proacl,p.proconfig,p.prosecdef) is not distinct from row(b.proowner,b.proacl,b.proconfig,b.prosecdef)
  from pg_proc p cross join claim_security_before b where p.oid='public.claim_jev_review_jobs(integer)'::regprocedure),
  'Claim function security changed';
 assert strpos(pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure),
  'for key share of c skip locked')>0, 'Case intake lock changed';
end $claim_security$;
update public.admin_review_cases set active=false;
insert into public.admin_review_cases(id,case_key,family,stage,item,members,fingerprint,active,created_at)
 select fixture_id('due-'||name),'due-'||name,'record','research',
  jsonb_build_object('queue_type','tags','id',fixture_id('due-'||name)),
  '[]','due-'||name,true,now()
 from unnest(array['old-retry','new-first','new-second','source-leased','research-leased','future']) name;
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,attempts,next_attempt_at)
 select id,fingerprint,case when case_key='due-old-retry' then 'retry' else 'queued' end,
  case when case_key='due-old-retry' then 1 else 0 end,
  now()+case case_key when 'due-old-retry' then interval '-1 day'
   when 'due-new-first' then interval '-1 hour' when 'due-new-second' then interval '-30 minutes'
   when 'due-future' then interval '1 hour' else interval '-2 days' end
 from public.admin_review_cases where active;
insert into api_private.review_source_verification_leases
 select id,fingerprint,now()+interval '1 hour' from public.admin_review_cases where case_key='due-source-leased';
insert into public.admin_review_research_jobs(case_id,fingerprint,status,lease_expires_at)
 select id,fingerprint,'running',now()+interval '1 hour' from public.admin_review_cases where case_key='due-research-leased'
 on conflict(case_id)do update set status='running',lease_expires_at=excluded.lease_expires_at;
do $within_source$
declare claimed jsonb;
begin
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1 and (claimed->0->>'case_id')::uuid=fixture_id('due-old-retry'),
  'New proposals overtook an older due retry in the same source';
end $within_source$;

insert into public.admin_review_cases(id,case_key,family,stage,item,members,fingerprint,active,created_at)
 values(fixture_id('due-other-retry'),'due-other-retry','record','research',
  jsonb_build_object('queue_type','staging','id',fixture_id('due-other-retry')),'[]','due-other-retry',true,now());
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,attempts,next_attempt_at)
 values(fixture_id('due-other-retry'),'due-other-retry','retry',1,now()-interval '12 hours');
do $across_sources$
declare claimed jsonb;
begin
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1 and (claimed->0->>'case_id')::uuid=fixture_id('due-other-retry'),
  'New proposals overtook an older due retry from another source';
end $across_sources$;

insert into public.admin_review_cases(id,case_key,family,stage,item,members,fingerprint,active,created_at)
 values(fixture_id('due-other-fresh'),'due-other-fresh','record','research',
  jsonb_build_object('queue_type','business-quality','id',fixture_id('due-other-fresh')),'[]','due-other-fresh',true,now());
do $fairness_and_guards$
declare claimed jsonb;before_count integer;
begin
 claimed:=public.claim_jev_review_jobs(2);
 assert jsonb_array_length(claimed)=2 and claimed @> jsonb_build_array(jsonb_build_object('case_id',fixture_id('due-new-first')))
  and claimed @> jsonb_build_array(jsonb_build_object('case_id',fixture_id('due-other-fresh'))),
  'A busy source crowded out another source';
 assert (select status='queued' from public.admin_review_automation_jobs where case_id=fixture_id('due-new-second'));
 assert not exists(select 1 from public.admin_review_automation_jobs where case_id in(
  fixture_id('due-source-leased'),fixture_id('due-research-leased'),fixture_id('due-future')) and status='running'),
  'Future work or a shared live lease was claimed';
 select count(*) into before_count from public.admin_review_automation_jobs where status='running';
 update public.admin_automations set enabled=false where slug='review_jev';
 assert public.claim_jev_review_jobs(16)='[]'::jsonb, 'Paused automation claimed work';
 assert before_count=(select count(*)from public.admin_review_automation_jobs where status='running');
 raise notice 'Due review order: older retries advance within and across sources; source fairness, shared leases, future backoff and pause preserved';
end $fairness_and_guards$;

update public.admin_review_cases set active=false;
update public.admin_automations set enabled=true where slug='review_jev';
insert into public.admin_review_cases(id,case_key,family,stage,item,members,fingerprint,active,created_at)
 select fixture_id('intake-'||n),'intake-'||n,'record','research',
  jsonb_build_object('queue_type','tags','id',fixture_id('intake-'||n),
   'confidence_score',case when n=131 then 0.8 else 0.7 end),
  '[]','current-intake-'||n,true,now()+n*interval '1 second'
 from generate_series(1,131) n;
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,attempts,outcome)
 values(fixture_id('intake-1'),'current-intake-1','blocked',1,'{"reason":"protected_review"}'),
  (fixture_id('intake-2'),'old-fingerprint','blocked',3,'{"reason":"insufficient_confidence"}');
do $bounded_intake$
declare claimed jsonb;
begin
 claimed:=public.claim_jev_review_jobs(1);
 assert (select count(*) from public.admin_review_automation_jobs j join public.admin_review_cases c
  on c.id=j.case_id and c.fingerprint=j.fingerprint where c.active)=65,
  'A single claim seeded more than 64 new or changed cases';
 assert exists(select 1 from public.admin_review_automation_jobs where case_id=fixture_id('intake-131')),
  'A newer case above the confidence threshold lost intake priority';
 assert jsonb_array_length(claimed)=1 and claimed->0->>'case_id'=fixture_id('intake-2')::text,
  'A current protected job was claimed or a changed fingerprint was skipped';
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1 and claimed->0->>'case_id'=fixture_id('intake-3')::text;
 assert (select count(*) from public.admin_review_automation_jobs j join public.admin_review_cases c
  on c.id=j.case_id and c.fingerprint=j.fingerprint where c.active)=129,
  'The next claim did not add the next bounded batch';
 claimed:=public.claim_jev_review_jobs(1);
 assert jsonb_array_length(claimed)=1 and claimed->0->>'case_id'=fixture_id('intake-4')::text;
 assert (select count(*) from public.admin_review_automation_jobs j join public.admin_review_cases c
  on c.id=j.case_id and c.fingerprint=j.fingerprint where c.active)=131,
  'The final claim did not finish seeding remaining cases';
end $bounded_intake$;
rollback;
