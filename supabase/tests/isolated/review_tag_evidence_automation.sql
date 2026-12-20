\set ON_ERROR_STOP on
\ir :native_tagging_fixture
select set_config('test.uid','',true),set_config('test.admin','false',true),set_config('app.entity_tag_mode','',true);
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
alter table public.events add column is_public boolean default true,add column city_id uuid,add column country_id uuid,
 add column field_provenance jsonb default '{}',add column updated_at timestamptz default now();
alter table public.venues add column seo_indexable boolean default true,add column city_id uuid,add column country_id uuid,
 add column field_provenance jsonb default '{}',add column updated_at timestamptz default now();
alter table public.organizations add column city_id uuid,add column field_provenance jsonb default '{}',add column updated_at timestamptz default now();
alter table public.unified_tags add column description text;
alter table public.tag_suggestions add column suggested_name text,add column suggested_slug text;
alter table public.event_sources add column id uuid default gen_random_uuid();
alter table public.venue_sources add column id uuid default gen_random_uuid();
alter table public.countries add column name text;
create table public.cities(id uuid,name text);
create table public.review_queue(entity_type text,entity_id uuid,status text,resolved_by uuid,details jsonb);
create table public.review_field_registry(id integer);
create table public.entity_review_queue(id uuid);
create table public.ingestion_staging(id uuid,enriched_data jsonb);
create function api_private.review_news_machine_outcome(jsonb) returns text language sql immutable as $$select null::text$$;
create table public.admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,fingerprint text default 'initial',active boolean default true);
create table public.admin_review_automation_jobs(case_id uuid primary key,fingerprint text default 'initial',status text default 'running',
 lease_token uuid default gen_random_uuid(),lease_expires_at timestamptz default now()+interval '5 minutes',
 attempts integer default 0,outcome jsonb default '{}',updated_at timestamptz,next_attempt_at timestamptz,review_block_reason text);
create table public.admin_review_sources(queue_key text,active boolean,view_name text,lock_table text);
create table public.admin_review_research_jobs(case_id uuid,fingerprint text,outcome jsonb);
create table public.admin_automations(slug text,enabled boolean);
insert into public.admin_automations values('review_jev',true);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
create table public.admin_review_automation_audit(case_id uuid,input_hash text,policy_version text,model text,decision jsonb,evidence jsonb,previous_value jsonb,next_value jsonb);
create view public.source_tags as select id from public.tag_suggestions where status='pending';
insert into public.admin_review_sources values('tags',true,'source_tags','tag_suggestions');
create function public._review_risk_blocked(text,text,uuid) returns boolean language sql immutable as $$select false$$;
\ir :native_tag_review_functions
\ir ../../migrations/20261215170859_review_tag_evidence_automation.sql

insert into public.venues(id,name,description,website)
 select fixture_id(n),'Fixture room '||n,'A public bar.','https://example.org/'||n from unnest(array[
 'accept','dry','boundary','stale','rollback','reviewed-assignment','manual','reviewer','reviewed-at','wrong-source','unknown','no-rule','retired','merged-tag',
 'merged-record','gated','field-hold','queue-hold','queue-actor','removed','mixed','bad-fingerprint'])n;
insert into public.events(id,title,description,website) values(fixture_id('event'),'Fixture event','A public event.','https://example.org/event'),
 (fixture_id('private'),'Private event','Private gathering.','https://example.org/private');
insert into public.organizations(id,name,description,website) values(fixture_id('organization'),'Fixture organization','Public organization.','https://example.org/organization');
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,metadata)
 select fixture_id('suggestion:'||n),'venue',fixture_id(n),(select id from public.unified_tags where slug='karaoke'),
 'karaoke','entity-tag-rules-v1','pending',0.7,'Source evidence requires review',
 jsonb_build_object('source_url','https://example.org/'||n,'excerpt','This exact venue hosts karaoke every Thursday.',
  'origin','catalogue-source-copy','reporter_email','PRIVATE_SENTINEL')
 from unnest(array['accept','dry','boundary','stale','rollback','reviewed-assignment','manual','reviewer','reviewed-at','wrong-source','unknown','no-rule','retired','merged-tag',
 'merged-record','gated','field-hold','queue-hold','queue-actor','removed','mixed','bad-fingerprint','event','private','organization'])n;
update public.tag_suggestions set entity_type='event' where entity_id in(fixture_id('event'),fixture_id('private'));
update public.tag_suggestions set entity_type='organization' where entity_id=fixture_id('organization');
update public.tag_suggestions set metadata=metadata||'{"manual_hold":false}' where entity_id=fixture_id('manual');
update public.tag_suggestions set reviewed_by=fixture_id('editor') where entity_id=fixture_id('reviewer');
update public.tag_suggestions set reviewed_at=now() where entity_id=fixture_id('reviewed-at');
update public.tag_suggestions set source='manual' where entity_id=fixture_id('wrong-source');
update public.tag_suggestions set tag_id=null,suggested_tag_name='Unknown raw label' where entity_id=fixture_id('unknown');
update public.tag_suggestions set tag_id=(select id from public.unified_tags where slug='sauna') where entity_id=fixture_id('no-rule');
update public.tag_suggestions set tag_id=(select id from public.unified_tags where slug='retired') where entity_id=fixture_id('retired');
insert into public.unified_tags(id,name,slug,status,merged_into_id) values(fixture_id('merged-tag'),'Merged tag','fixture-merged','merged',(select id from unified_tags where slug='karaoke'));
update public.tag_suggestions set tag_id=fixture_id('merged-tag') where entity_id=fixture_id('merged-tag');
update public.venues set duplicate_of_id=fixture_id('accept') where id=fixture_id('merged-record');
update public.venues set safety_gated=true where id=fixture_id('gated');
update public.venues set field_provenance='{"tags":{"manual_hold":true}}' where id=fixture_id('field-hold');
update public.events set is_public=false where id=fixture_id('private');
insert into public.review_queue values('tag_suggestion',fixture_id('suggestion:queue-hold'),'pending',null,'{"manual_hold":true}'),
 ('tag_suggestions',fixture_id('suggestion:queue-actor'),'pending',fixture_id('editor'),'{}');
insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,reviewed_by)
 values('venue',fixture_id('removed'),(select id from unified_tags where slug='karaoke'),'An old removal','entity-tag-rules-v1','rejected',fixture_id('editor'));
-- Publicly reviewed pre-existing assignments must keep their entire provenance.
insert into public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,reviewed_at,evidence)
 values((select id from public.unified_tags where slug='karaoke'),fixture_id('reviewed-assignment'),'venues','manual',now(),'{"reviewer":"existing"}');
select set_config('app.entity_tag_mode','legacy',true);
update public.venues set tags=array['karaoke'] where id=fixture_id('reviewed-assignment');
select set_config('app.entity_tag_mode','',true);
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('case:'||q.entity_id),'record',jsonb_build_object('queue_type','tags','id',q.id,'title',q.suggested_tag_name,
  'entity_table',q.entity_type,'entity_id',q.entity_id,'risk','integrity'),jsonb_build_array(jsonb_build_object('queue_type','tags','id',q.id))
 from public.tag_suggestions q where q.id::text in(select fixture_id('suggestion:'||n)::text from unnest(array[
 'accept','dry','boundary','stale','rollback','reviewed-assignment','manual','reviewer','reviewed-at','wrong-source','unknown','no-rule','retired','merged-tag',
 'merged-record','gated','field-hold','queue-hold','queue-actor','removed','mixed','bad-fingerprint','event','private','organization'])n);
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('pending-other')))
 where item->>'entity_id'=fixture_id('mixed')::text;
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status)
 values(fixture_id('pending-other'),'venue',fixture_id('mixed'),'Another unresolved label','entity-tag-rules-v1','pending');
insert into public.admin_review_automation_jobs(case_id,status,review_block_reason)
 select id,'blocked','missing_source_url' from public.admin_review_cases;
update public.admin_review_automation_jobs set fingerprint='old' where case_id=fixture_id('case:'||fixture_id('bad-fingerprint'));
\ir :tag_evidence_retry_policy
create table fixture_before_support_contract as select jsonb_build_object('owner',proowner,'acl',proacl,
 'config',proconfig,'definer',prosecdef) value from pg_proc
 where oid='public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure;
\ir ../../migrations/99991797411248_review_selected_action_support.sql

create function public.fixture_finish(p_label text,p_probability numeric,p_dry_run boolean default false,p_broad_support jsonb default null)
returns jsonb language plpgsql as $$
declare c public.admin_review_cases;ctx jsonb;lease uuid:=gen_random_uuid();answers jsonb;
begin
 select * into strict c from public.admin_review_cases where item->>'id'=public.fixture_id('suggestion:'||p_label)::text;
 update public.admin_review_automation_jobs set status='running',fingerprint=c.fingerprint,lease_token=lease,lease_expires_at=now()+interval '5 minutes' where case_id=c.id;
 ctx:=api_private.jev_context(c.id);
 answers:=jsonb_build_object('decision',jsonb_build_object('type','choice','choice','approve_tag','confidence',0.2,
  'probabilities',jsonb_build_object('approve_tag',p_probability,'reject',(1-p_probability)/2,'abstain',(1-p_probability)/2)));
 answers:=answers||(select jsonb_object_agg(n,jsonb_build_object('type','choice','choice','supported','confidence',0.2,
  'probabilities',jsonb_build_object('supported',p_probability,'missing',(1-p_probability)/2,'conflicting',(1-p_probability)/2)))
  from unnest(array['support','support_approve_tag'])n);
 if p_broad_support is not null then answers:=jsonb_set(answers,'{support}',p_broad_support);end if;
 answers:=answers||jsonb_build_object('risk',jsonb_build_object('type','choice','choice','routine','confidence',0.2,
  'probabilities',jsonb_build_object('routine',p_probability,'human',(1-p_probability)/2,'sensitive',(1-p_probability)/2)));
 return public.finish_jev_review_job(c.id,lease,ctx->>'input_hash',jsonb_build_object('evaluation',jsonb_build_object('model','fixture','answers',answers)),
  jsonb_build_array(jsonb_build_object('url','https://example.org/'||p_label,'text','This exact public record hosts karaoke weekly.','retrieved_at',now())),p_dry_run);
end$$;

do $test$
declare ctx jsonb;r jsonb;n text;tag uuid:=(select id from public.unified_tags where slug='karaoke');
 before_record jsonb;before_assignment jsonb;failed boolean;
begin
 foreach n in array array['manual','reviewer','reviewed-at','wrong-source','merged-record','gated','field-hold','queue-hold','queue-actor','private'] loop
  assert api_private.tag_review_automation_context(public.fixture_id('suggestion:'||n))->>'blocker'='protected_review','Missing hold: '||n;
 end loop;
 foreach n in array array['unknown','no-rule','retired','merged-tag','removed'] loop
  assert api_private.tag_review_automation_context(public.fixture_id('suggestion:'||n))->>'eligible'='false','Invalid automatic tag: '||n;
 end loop;
 ctx:=api_private.jev_context(public.fixture_id('case:'||public.fixture_id('accept')));
 assert ctx#>>'{proposal,field}'='tags' and ctx#>>'{proposal,proposed_value,name}'='Karaoke';
 assert ctx#>>'{proposal,source_url}'='https://example.org/accept' and ctx->'urls'?'https://example.org/accept';
 assert ctx#>>'{related,canonical,name}'='Karaoke' and ctx::text not like '%PRIVATE_SENTINEL%';
 assert exists(select 1 from jsonb_array_elements(ctx->'candidates') x where x->>'id'='approve_tag' and x->>'action'='approve');
 assert (select status='blocked' from public.admin_review_automation_jobs where case_id=public.fixture_id('case:'||public.fixture_id('manual')));
 assert (select status='blocked' from public.admin_review_automation_jobs where case_id=public.fixture_id('case:'||public.fixture_id('bad-fingerprint')));
 assert (select status='queued' from public.admin_review_automation_jobs where case_id=public.fixture_id('case:'||public.fixture_id('accept')));
 assert public.fixture_finish('dry',0.8,true)->>'status'='preview';
 assert (select status='pending' from public.tag_suggestions where id=public.fixture_id('suggestion:dry'));
 failed:=false;
 begin perform public.fixture_finish('boundary',0.7);exception when raise_exception then failed:=true;end;
 assert failed,'Exactly 70 percent applied';
 select to_jsonb(v) into before_record from public.venues v where id=public.fixture_id('accept');
 r:=public.fixture_finish('accept',0.8);
 assert r->>'status'='applied',r::text;
 assert (select tags=array['karaoke'] from public.venues where id=public.fixture_id('accept'));
 assert (select to_jsonb(v)-array['tags','enrichment_status','updated_at'] from public.venues v where id=public.fixture_id('accept'))=
  before_record-array['tags','enrichment_status','updated_at'];
 assert (select status='auto_approved' and reviewed_by is null from public.tag_suggestions where id=public.fixture_id('suggestion:accept'));
 assert (select assignment_source='jev-review-v1' and reviewed_at is null from public.unified_tag_assignments
  where tag_id=tag and entity_id=public.fixture_id('accept') and entity_type='venues');
 assert exists(select 1 from public.venue_tag_assignments where tag_id=tag and venue_id=public.fixture_id('accept'));
 assert not (select active from public.admin_review_cases where item->>'id'=public.fixture_id('suggestion:accept')::text);
 assert public.fixture_finish('event',0.8)->>'status'='applied';
 assert public.fixture_finish('organization',0.8)->>'status'='applied';
 assert public.fixture_finish('mixed',0.8)->>'status'='applied';
 assert (select active and members->0->>'id'=public.fixture_id('pending-other')::text from public.admin_review_cases
  where id=public.fixture_id('case:'||public.fixture_id('mixed'))),'Mixed case lost its pending member';
 select to_jsonb(a) into before_assignment from public.unified_tag_assignments a where entity_id=public.fixture_id('reviewed-assignment') and tag_id=tag;
 assert public.fixture_finish('reviewed-assignment',0.8)->>'status'='applied';
 assert before_assignment=(select to_jsonb(a) from public.unified_tag_assignments a where entity_id=public.fixture_id('reviewed-assignment') and tag_id=tag);
 update public.admin_automations set enabled=false;
 begin perform api_private.apply_source_reviewed_tag(public.fixture_id('suggestion:dry'),tag,'Fixture');raise exception 'Pause ignored';
 exception when raise_exception then assert sqlerrm='Review automation paused';end;
 update public.admin_automations set enabled=true;
 assert not has_function_privilege('anon','api_private.tag_review_automation_context(uuid,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.apply_source_reviewed_tag(uuid,uuid,text)','execute');
 raise notice 'Tag evidence: native tag fixtures, exact public proposal/URL projection, governed canonical actions, strict >70, machine provenance, native tag arrays and both graphs, reviewed provenance, mixed-case closure, preview, pause and ACLs passed';
end $test$;

do $stale$
declare c public.admin_review_cases;ctx jsonb;lease uuid:=gen_random_uuid();result jsonb;
begin
 select * into strict c from public.admin_review_cases where id=public.fixture_id('case:'||public.fixture_id('stale'));
 update public.admin_review_automation_jobs set status='running',lease_token=lease,lease_expires_at=now()+interval '5 minutes' where case_id=c.id;
 ctx:=api_private.jev_context(c.id);
 update public.tag_suggestions set metadata=metadata||'{"excerpt":"Source claim changed while checking"}' where id=public.fixture_id('suggestion:stale');
 result:=public.finish_jev_review_job(c.id,lease,ctx->>'input_hash','{}','[]',false);
 assert result->>'status'='stale';
 assert (select status='pending' from public.tag_suggestions where id=public.fixture_id('suggestion:stale'));
 assert (select tags='{}' from public.venues where id=public.fixture_id('stale'));
end $stale$;

create function public.fixture_break_tag_write() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('rollback') then new.name:='Unexpected mutation';end if;return new;end$$;
create trigger fixture_break_tag_write before update on public.venues for each row execute function public.fixture_break_tag_write();
do $rollback$
declare result jsonb;
begin
 result:=public.fixture_finish('rollback',0.8);
 assert result->>'status'='blocked',result::text;
 assert (select status='pending' from public.tag_suggestions where id=public.fixture_id('suggestion:rollback'));
 assert (select tags='{}' and name='Fixture room rollback' from public.venues where id=public.fixture_id('rollback'));
 assert not exists(select 1 from public.unified_tag_assignments where entity_id=public.fixture_id('rollback'));
 assert not exists(select 1 from public.admin_review_repairs where entity_id=public.fixture_id('suggestion:rollback'));
 assert current_setting('app.entity_tag_mode',true)='';
 raise notice 'Tag evidence stale-source refusal and atomic source/record/assignment/audit rollback passed';
end $rollback$;

create function public.fixture_sequential_tag_approval(p_fixed boolean) returns void language plpgsql as $fn$
declare kind text;label text;entity uuid;proposal uuid;prior_tag uuid:=(select id from unified_tags where slug='sauna');
 previous_assignment jsonb;previous_venue_assignment jsonb;result jsonb;tbl text;storage_type text;
begin
 foreach kind in array array['venue','event','organization'] loop
  label:='provenance-'||kind;entity:=fixture_id(label);proposal:=fixture_id('suggestion:'||label);
  tbl:=case kind when 'venue' then 'venues' when 'event' then 'events' else 'organizations' end;
  storage_type:=case kind when 'venue' then 'venues' else kind end;
  if not p_fixed then
   perform set_config('app.entity_tag_mode','legacy',true);
   execute format('insert into public.%I(id,%I,description,website,tags) values($1,$2,$3,$4,$5)',
    tbl,case kind when 'event' then 'title' else 'name' end)
    using entity,'Sequential fixture','Public record.','https://example.org/'||label,array['sauna'];
   perform set_config('app.entity_tag_mode','',true);
   update unified_tag_assignments set assignment_source='jev-review-v1',assignment_context='Previous publisher approval',
    evidence='{"source_url":"https://example.org/previous","human_reviewed":false}'
    where entity_id=entity and tag_id=prior_tag and entity_type=storage_type;
   insert into tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
    values(proposal,kind,entity,(select id from unified_tags where slug='karaoke'),'karaoke','entity-tag-rules-v1','pending',
     'Source evidence requires review',jsonb_build_object('source_url','https://example.org/'||label));
   insert into admin_review_cases(id,family,item,members)
    values(fixture_id('case:'||entity),'record',jsonb_build_object('queue_type','tags','id',proposal,'title','karaoke',
     'entity_table',kind,'entity_id',entity,'risk','integrity'),jsonb_build_array(jsonb_build_object('queue_type','tags','id',proposal)));
   insert into admin_review_automation_jobs(case_id) values(fixture_id('case:'||entity));
  end if;
  select to_jsonb(a) into strict previous_assignment from unified_tag_assignments a
   where a.entity_id=entity and a.tag_id=prior_tag and a.entity_type=storage_type;
  select to_jsonb(a) into previous_venue_assignment from venue_tag_assignments a where a.venue_id=entity and a.tag_id=prior_tag;
  result:=fixture_finish(label,0.98);
  if not p_fixed then
   assert result->>'status'='blocked',result::text;
   assert result->>'reason'='application_guard: Native tag writer changed unrelated assignments',result::text;
   -- The minimal fixture stores the production job classifier's cached field.
   update admin_review_automation_jobs set review_block_reason=result->>'reason' where case_id=fixture_id('case:'||entity);
   assert (select status='pending' from tag_suggestions where id=proposal);
  else
   assert result->>'status'='applied',result::text;
   assert (select status='auto_approved' and reviewed_by is null from tag_suggestions where id=proposal);
   assert exists(select 1 from unified_tag_assignments where entity_id=entity and entity_type=storage_type
    and tag_id=(select id from unified_tags where slug='karaoke') and assignment_source='jev-review-v1' and reviewed_at is null);
  end if;
  assert previous_assignment=(select to_jsonb(a) from unified_tag_assignments a
   where a.entity_id=entity and a.tag_id=prior_tag and a.entity_type=storage_type),'Prior machine provenance changed';
  if kind='venue' then
   assert previous_venue_assignment=(select to_jsonb(a) from venue_tag_assignments a where a.venue_id=entity and a.tag_id=prior_tag),
    'Existing venue assignment changed';
  end if;
 end loop;
end $fn$;
select fixture_sequential_tag_approval(false);
update admin_review_automation_jobs set status='blocked',
 review_block_reason='application_guard: Native tag writer changed unrelated assignments'
 where case_id in(select fixture_id('case:'||fixture_id(n)) from unnest(array['manual','private','bad-fingerprint'])n);
create table before_provenance_held_jobs as select case_id,to_jsonb(j) value from admin_review_automation_jobs j
 where case_id in(select fixture_id('case:'||fixture_id(n)) from unnest(array['manual','private','bad-fingerprint'])n);
\ir ../../migrations/99991797391546_review_tag_assignment_provenance.sql
do $test$begin
 assert (select count(*)=3 from admin_review_automation_jobs where status='queued' and outcome->>'retry_policy'='tag_assignment_provenance:v1');
 assert (select count(*)=3 from admin_review_repairs where reason='tag_assignment_provenance_retry:v1');
 assert not exists(select 1 from before_provenance_held_jobs b join admin_review_automation_jobs j using(case_id) where b.value<>to_jsonb(j)),
  'Held, private or stale job requeued';
end $test$;
select fixture_sequential_tag_approval(true);
do $test$declare previous_assignment jsonb;begin
 select to_jsonb(a) into strict previous_assignment from unified_tag_assignments a
  where a.entity_id=fixture_id('reviewed-assignment') and a.tag_id=(select id from unified_tags where slug='karaoke');
 perform set_config('app.entity_tag_mode','legacy',true);
 update venues set tags=array['karaoke','sauna'] where id=fixture_id('reviewed-assignment');
 perform set_config('app.entity_tag_mode','',true);
 assert previous_assignment=(select to_jsonb(a) from unified_tag_assignments a
  where a.entity_id=fixture_id('reviewed-assignment') and a.tag_id=(select id from unified_tags where slug='karaoke')),
  'Native rebuild changed reviewed human provenance';
 raise notice 'Sequential tag approvals: native pre-fix guard failure and rollback reproduced for venue/event/organization; prior machine evidence and both graphs preserved; fresh checked retry applies; held/private/stale jobs unchanged';
end $test$;

do $test$
declare broad jsonb;bad jsonb;failed boolean;before_record jsonb;r jsonb;
begin
 broad:='{"type":"choice","choice":"supported","confidence":0.42,"probabilities":{"supported":0.61,"missing":0.13,"conflicting":0.26}}';
 assert fixture_finish('dry',0.8,true,broad)->>'status'='preview',
  'Duplicate broad certainty still blocks exact-action evidence';
 assert fixture_finish('dry',0.8,true,jsonb_set(broad,'{probabilities}','{"supported":0.7,"missing":0.15,"conflicting":0.15}'))->>'status'='preview';
 for bad in select value from jsonb_array_elements(jsonb_build_array(
  jsonb_set(broad,'{choice}','"missing"'),jsonb_set(broad,'{choice}','"conflicting"'),
  jsonb_set(broad,'{probabilities}','{"supported":0.4,"missing":0.5,"conflicting":0.1}'),
  jsonb_set(broad,'{probabilities}','{"supported":0.6,"missing":0.1,"conflicting":0.1}'),
  jsonb_set(broad,'{probabilities}','{"supported":1.1,"missing":-0.1,"conflicting":0}'),
  jsonb_set(broad,'{probabilities}','{"supported":0.6,"missing":0.2,"conflicting":0.2,"extra":0}'),
  jsonb_set(broad,'{probabilities}','{"supported":0.6,"missing":0.4}'),
  jsonb_set(broad,'{probabilities}','{"supported":"0.6","missing":0.2,"conflicting":0.2}'),
  jsonb_set(broad,'{probabilities}','[]'),jsonb_set(broad,'{probabilities}','null'),
  jsonb_set(broad,'{confidence}','-0.1'),jsonb_set(broad,'{confidence}','1.1')))
 loop
  failed:=false;
  begin perform fixture_finish('dry',0.8,true,bad);
  exception when others then failed:=true;end;
  assert failed,'Invalid or contradictory broad evidence accepted: '||bad;
 end loop;
 select to_jsonb(v) into before_record from venues v where id=fixture_id('dry');
 r:=fixture_finish('dry',0.8,false,broad);
 assert r->>'status'='applied',r::text;
 assert(select status='auto_approved' and reviewed_by is null from tag_suggestions where id=fixture_id('suggestion:dry'));
 assert not(select active from admin_review_cases where id=fixture_id('case:'||fixture_id('dry')));
 assert before_record-array['tags','enrichment_status','updated_at']=(select to_jsonb(v)-array['tags','enrichment_status','updated_at'] from venues v where id=fixture_id('dry'));
 assert (select jsonb_build_object('owner',proowner,'acl',proacl,'config',proconfig,'definer',prosecdef) from pg_proc
  where oid='public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure)=(select value from fixture_before_support_contract),
  'Finisher owner, grants or security settings changed';
 raise notice 'Selected-action support: real native finisher applies with exact-action evidence, broad missing/conflict veto and malformed/range/distribution/choice rejection, unchanged unrelated facts, machine provenance and ACLs passed';
end $test$;

-- Exercise import cleanup against the same native vocabulary and tag triggers.
alter table public.countries add column duplicate_of_id uuid,add column shell_status text default 'real';
alter table public.cities add column duplicate_of_id uuid,add column shell_status text default 'real';
alter table public.unified_tags add column publication_role text,add column publication_role_reviewed_at timestamptz,
 add column canonical_entity_type text,add column canonical_entity_id uuid,add column canonical_entity_reviewed_at timestamptz,
 add column restoration_review_required boolean default false,add column deprecation_reason text;
alter table public.tag_suggestions add column created_at timestamptz default now();
alter table public.admin_review_cases add column updated_at timestamptz default now();
create function public.admin_review_item(text,uuid) returns jsonb language sql as $$
 select to_jsonb(s) from public.tag_suggestions s where $1='tags' and s.id=$2 and s.status='pending'$$;
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'existing_resolution',0);end$$;
\ir ../../migrations/99991797336852_review_redundant_location_tags.sql
\ir ../../migrations/99991797338667_review_location_tag_scan_bounds.sql
\ir ../../migrations/20261215181044_review_country_import_markers.sql

insert into public.admin_automations values('review_automatic_resolution',true);
insert into public.countries(id,code,name) select fixture_id('marker-country:'||x),x,'Fixture country '||x
 from unnest(array['US','DE','GB','FR','CA','AA','BB','CC','DD','EE'])x;
update public.countries set duplicate_of_id=fixture_id('marker-country:US') where code='AA';
update public.countries set shell_status='placeholder' where code='BB';
insert into public.unified_tags(id,slug,name) values(fixture_id('marker-tag'),'fr-venue','Existing governed vocabulary');
insert into public.unified_tags(id,slug,name,status,publication_role,deprecation_reason)
 select fixture_id('retired-marker:'||x),lower(x)||'-venue','Retired import marker '||x,'deprecated','utility','Existing retirement decision'
 from unnest(array['US','CC','DD','EE'])x;
update public.unified_tags set restoration_review_required=true where slug='cc-venue';
update public.unified_tags set publication_role='article' where slug='dd-venue';
update public.unified_tags set merged_into_id=fixture_id('marker-tag') where slug='ee-venue';
insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status)
 select id,'ca-venue','ca-venue','approved' from public.unified_tags where slug='karaoke';
insert into public.venues(id,name,country_id)
 select fixture_id('marker:'||n),'Import fixture '||n,fixture_id('marker-country:US') from unnest(array[
 'accept','de','mixed','changed','ontology-change','dry','rollback','manual','reviewer','reviewed-at','wrong-source','wrong-reason','wrong-origin',
 'raw-mismatch','resolved','tag-id','array-metadata','field-hold','field-manual','manual-added','queue-hold','queue-actor','gated','private','closed','merged','cruising',
 'missing-country','wrong-country','uk','tag','alias','merged-country','placeholder-country','restoration','retired-article','merged-tag',
 'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])n;
update public.venues set country_id=fixture_id('marker-country:'||case name
 when 'Import fixture de' then 'DE' when 'Import fixture uk' then 'GB' when 'Import fixture tag' then 'FR'
 when 'Import fixture alias' then 'CA' when 'Import fixture merged-country' then 'AA' when 'Import fixture placeholder-country' then 'BB'
 when 'Import fixture restoration' then 'CC' when 'Import fixture retired-article' then 'DD' when 'Import fixture merged-tag' then 'EE'
 else 'DE' end) where name in('Import fixture de','Import fixture uk','Import fixture tag','Import fixture alias',
 'Import fixture merged-country','Import fixture placeholder-country','Import fixture wrong-country','Import fixture restoration','Import fixture retired-article','Import fixture merged-tag');
update public.venues set safety_gated=true where id=fixture_id('marker:gated');
update public.venues set seo_indexable=false where id=fixture_id('marker:private');
update public.venues set category='cruising' where id=fixture_id('marker:cruising');
update public.venues set closed_at=now() where id=fixture_id('marker:closed');
update public.venues set duplicate_of_id=fixture_id('marker:accept') where id=fixture_id('marker:merged');
update public.venues set country_id=null where id=fixture_id('marker:missing-country');
update public.venues set field_provenance='{"tags":{"manual_hold":false}}' where id=fixture_id('marker:field-hold');
update public.venues set field_provenance='{"tags":{"source":"human"}}' where id=fixture_id('marker:field-manual');
update public.venues set enrichment_status=jsonb_set(enrichment_status,'{tagging_v1,manual_added}','["us-venue"]') where id=fixture_id('marker:manual-added');
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,confidence,reason,metadata)
 select fixture_id('marker-suggestion:'||substring(v.name from 16)),'venue',v.id,
  case substring(v.name from 16) when 'uk' then 'uk-venue' when 'wrong-country' then 'us-venue' else lower(c.code)||'-venue' end,
  'entity-tag-rules-v1','pending',0.7,'Source evidence requires review',
  jsonb_build_object('origin','imported-tag','fingerprint','same-import','raw_label',
   case substring(v.name from 16) when 'uk' then 'uk-venue' when 'wrong-country' then 'us-venue' else lower(c.code)||'-venue' end)
 from public.venues v left join public.countries c on c.id=v.country_id where v.name like 'Import fixture %';
update public.tag_suggestions set source='manual' where id=fixture_id('marker-suggestion:wrong-source');
update public.tag_suggestions set reason='Keep for review' where id=fixture_id('marker-suggestion:wrong-reason');
update public.tag_suggestions set reviewed_by=fixture_id('editor') where id=fixture_id('marker-suggestion:reviewer');
update public.tag_suggestions set reviewed_at=now() where id=fixture_id('marker-suggestion:reviewed-at');
update public.tag_suggestions set metadata=metadata||'{"origin":"manual"}' where id=fixture_id('marker-suggestion:wrong-origin');
update public.tag_suggestions set metadata=metadata||'{"raw_label":"other"}' where id=fixture_id('marker-suggestion:raw-mismatch');
update public.tag_suggestions set metadata=metadata||'{"review_resolution":{"policy":"editorial"}}' where id=fixture_id('marker-suggestion:resolved');
update public.tag_suggestions set metadata='[]' where id=fixture_id('marker-suggestion:array-metadata');
update public.tag_suggestions set tag_id=fixture_id('marker-tag') where id=fixture_id('marker-suggestion:tag-id');
update public.tag_suggestions set metadata=metadata||'{"manual_hold":false}' where id=fixture_id('marker-suggestion:manual');
update public.tag_suggestions s set metadata=metadata||jsonb_build_object(n,true) from unnest(array[
 'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])n
 where s.id=fixture_id('marker-suggestion:'||n);
insert into public.review_queue values('tag_suggestion',fixture_id('marker-suggestion:queue-hold'),'pending',null,'{"manual_hold":false}'),
 ('tag_suggestions',fixture_id('marker-suggestion:queue-actor'),'pending',fixture_id('editor'),'{}');
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('marker-case:'||s.id),'record',jsonb_build_object('queue_type','tags','id',s.id),
  jsonb_build_array(jsonb_build_object('queue_type','tags','id',s.id)) from public.tag_suggestions s
 where s.id=fixture_id('marker-suggestion:accept') or s.id=fixture_id('marker-suggestion:de') or s.id=fixture_id('marker-suggestion:mixed');
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('queue_type','general-review','id',fixture_id('other-marker-finding')))
 where item->>'id'=fixture_id('marker-suggestion:mixed')::text;

do $$begin
 assert api_private.redundant_country_import_marker('venue',fixture_id('marker:accept'),'us-venue') is null,'Pre-fix retired marker not reproduced';
end$$;
\ir ../../migrations/20261215181408_review_retired_country_import_markers.sql

create function public.fixture_break_marker_cleanup() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('marker-suggestion:rollback') then
  update public.venues set name='Unexpected mutation' where id=new.entity_id;end if;return new;end$$;
create trigger fixture_break_marker_cleanup after update of status on public.tag_suggestions for each row execute function public.fixture_break_marker_cleanup();
do $$begin
 begin perform api_private.reconcile_country_import_markers(100,false);raise exception 'Expected immutable-fact guard';
 exception when raise_exception then assert sqlerrm like 'Country import cleanup changed existing facts %',sqlerrm;end;
 assert (select name='Import fixture rollback' from public.venues where id=fixture_id('marker:rollback'));
 assert not exists(select 1 from public.admin_review_repairs where reason='country_import_marker:v1');
end$$;
drop trigger fixture_break_marker_cleanup on public.tag_suggestions;
do $markers$
declare result jsonb;before_entities jsonb;before_assignments jsonb;before_vocabulary jsonb;excluded jsonb;
begin
 select jsonb_agg(to_jsonb(v) order by id) into before_entities from public.venues v;
 select jsonb_agg(to_jsonb(a) order by id) into before_assignments from public.unified_tag_assignments a;
 select jsonb_agg(to_jsonb(t) order by id) into before_vocabulary from public.unified_tags t;
 select jsonb_agg(to_jsonb(s) order by id) into excluded from public.tag_suggestions s
  where s.entity_id in(select id from public.venues where name like 'Import fixture %')
   and s.id not in(select fixture_id('marker-suggestion:'||n) from unnest(array['accept','de','mixed','changed','ontology-change','dry','rollback'])n);
 assert api_private.redundant_country_import_marker('event',fixture_id('marker:accept'),'us-venue') is null;
 assert api_private.redundant_country_import_marker('venue',fixture_id('marker:accept'),$q$us-venue';select 1;$q$) is null;
 assert api_private.reconcile_country_import_markers(0,false)->>'redundant_proposals'='0';
 assert api_private.reconcile_country_import_markers(100,true)->>'redundant_proposals'='7';
 assert api_private.reconcile_country_import_markers(1,false)->>'redundant_proposals'='1';
 result:=api_private.reconcile_country_import_markers(100,false);
 assert result->>'redundant_proposals'='6',result::text;
 assert (select count(*)=2 from public.admin_review_cases where not active and item->>'id' in(
  fixture_id('marker-suggestion:accept')::text,fixture_id('marker-suggestion:de')::text));
 assert (select active from public.admin_review_cases where item->>'id'=fixture_id('marker-suggestion:mixed')::text);
 assert excluded=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s
  where s.entity_id in(select id from public.venues where name like 'Import fixture %')
   and s.id not in(select fixture_id('marker-suggestion:'||n) from unnest(array['accept','de','mixed','changed','ontology-change','dry','rollback'])n));
 assert before_entities=(select jsonb_agg(to_jsonb(v) order by id) from public.venues v);
 assert before_assignments=(select jsonb_agg(to_jsonb(a) order by id) from public.unified_tag_assignments a);
 assert before_vocabulary=(select jsonb_agg(to_jsonb(t) order by id) from public.unified_tags t);
 assert api_private.reconcile_country_import_markers(100,false)->>'redundant_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('marker:accept'),null,'us-venue','{"origin":"imported-tag","raw_label":"us-venue","fingerprint":"same-import"}');
 assert (select status='rejected' and metadata#>>'{review_resolution,human_reviewed}'='false' from public.tag_suggestions where id=fixture_id('marker-suggestion:accept'));
 -- Existing automatic retirement reopens on changed facts, even with same input fingerprint.
 update public.venues set country_id=fixture_id('marker-country:DE') where id=fixture_id('marker:changed');
 perform api_private.queue_entity_tag('venue',fixture_id('marker:changed'),null,'us-venue','{"origin":"imported-tag","raw_label":"us-venue","fingerprint":"same-import"}');
 assert (select status='pending' and reviewed_at is null and not metadata?'review_resolution' from public.tag_suggestions where id=fixture_id('marker-suggestion:changed'));
 insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status)
  select id,'us-venue','us-venue','approved' from public.unified_tags where slug='karaoke';
 perform api_private.queue_entity_tag('venue',fixture_id('marker:ontology-change'),null,'us-venue','{"origin":"imported-tag","raw_label":"us-venue","fingerprint":"same-import"}');
 assert (select status='pending' and reviewed_at is null from public.tag_suggestions where id=fixture_id('marker-suggestion:ontology-change'));
 update public.admin_automations set enabled=false where slug='review_automatic_resolution';
 assert api_private.reconcile_country_import_markers(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_automatic_resolution';
 assert api_private.run_review_automatic_resolution(1,true)?'country_import_markers';
 assert not has_function_privilege('anon','api_private.reconcile_country_import_markers(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.redundant_country_import_marker(text,uuid,text,boolean)','execute');
 perform set_config('test.uid',fixture_id('editor')::text,true);
 begin perform api_private.reconcile_country_import_markers(1,true);raise exception 'Human actor allowed';
 exception when raise_exception then assert sqlerrm<>'Human actor allowed';end;
 perform set_config('test.uid','',true);
 raise notice 'Country markers: 7 exact retirements, 37 exclusions, existing retired utility terms and restoration holds, immutable records/vocabulary/assignments, mixed cases, bounded preview, rollback, replay, changed geography/vocabulary, pause and ACLs passed';
end $markers$;

-- A retired glossary slug is not an unknown new concept. Respect the existing
-- decision without removing assignments or changing its publication role.
update public.unified_tags set restoration_review_required=true where slug='dd-venue';
insert into public.unified_tags(id,slug,name,status,publication_role,deprecation_reason)
 select fixture_id('retired-term:'||n),n,'Retired fixture '||n,'deprecated','article','Existing retirement decision'
 from unnest(array['obsolete-import','retired-merged','retired-restoration','retired-no-reason','retired-held','retired-alias'])n;
update public.unified_tags set merged_into_id=(select id from public.unified_tags where slug='karaoke') where slug='retired-merged';
update public.unified_tags set restoration_review_required=true where slug='retired-restoration';
update public.unified_tags set deprecation_reason=null where slug='retired-no-reason';
update public.unified_tags set enrichment_status='{"manual_hold":false}' where slug='retired-held';
insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status)
 select id,'retired-alias','retired-alias','approved' from public.unified_tags where slug='karaoke';
insert into public.venues(id,name) select fixture_id('retired:'||n),'Retired fixture room '||n from unnest(array[
 'accept','dry','mixed','event','organization','stale','rollback','manual','reviewer','reviewed-at','wrong-source','wrong-reason','wrong-origin',
 'raw-mismatch','resolved','tag-id','array-metadata','field-hold','field-manual','manual-added','queue-hold','queue-actor','gated','private',
 'merged','cruising','closed','active','merged-tag','restoration','reason-missing','tag-hold','alias','unknown','new-source'])n;
insert into public.events(id,title) values(fixture_id('retired:event'),'Retired fixture event');
insert into public.organizations(id,name) values(fixture_id('retired:organization'),'Retired fixture organization');
update public.venues set safety_gated=true where id=fixture_id('retired:gated');
update public.venues set seo_indexable=false where id=fixture_id('retired:private');
update public.venues set duplicate_of_id=fixture_id('retired:accept') where id=fixture_id('retired:merged');
update public.venues set category='cruising' where id=fixture_id('retired:cruising');
update public.venues set closed_at=now() where id=fixture_id('retired:closed');
update public.venues set field_provenance='{"tags":{"manual_hold":false}}' where id=fixture_id('retired:field-hold');
update public.venues set field_provenance='{"tags":{"source":"human"}}' where id=fixture_id('retired:field-manual');
update public.venues set enrichment_status=jsonb_set(enrichment_status,'{tagging_v1,manual_added}','["obsolete-import"]') where id=fixture_id('retired:manual-added');
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('retired-suggestion:'||substring(v.name from 22)),
  case substring(v.name from 22) when 'event' then 'event' when 'organization' then 'organization' else 'venue' end,v.id,
  case substring(v.name from 22) when 'active' then 'karaoke' when 'merged-tag' then 'retired-merged' when 'restoration' then 'retired-restoration'
   when 'reason-missing' then 'retired-no-reason' when 'tag-hold' then 'retired-held' when 'alias' then 'retired-alias' when 'unknown' then 'unknown-retired-label' else 'obsolete-import' end,
  'entity-tag-rules-v1','pending','Source evidence requires review','{}' from public.venues v
 where v.name like 'Retired fixture room %' and v.id<>fixture_id('retired:new-source');
update public.tag_suggestions set metadata=jsonb_build_object('origin','imported-tag','raw_label',suggested_tag_name,'fingerprint','same-import')
 where id in(select fixture_id('retired-suggestion:'||substring(name from 22)) from public.venues where name like 'Retired fixture room %');
update public.tag_suggestions set metadata=metadata||'{"manual_hold":false}' where id=fixture_id('retired-suggestion:manual');
update public.tag_suggestions set reviewed_by=fixture_id('editor') where id=fixture_id('retired-suggestion:reviewer');
update public.tag_suggestions set reviewed_at=now() where id=fixture_id('retired-suggestion:reviewed-at');
update public.tag_suggestions set source='manual' where id=fixture_id('retired-suggestion:wrong-source');
update public.tag_suggestions set reason='Keep for review' where id=fixture_id('retired-suggestion:wrong-reason');
update public.tag_suggestions set metadata=metadata||'{"origin":"manual"}' where id=fixture_id('retired-suggestion:wrong-origin');
update public.tag_suggestions set metadata=metadata||'{"raw_label":"other"}' where id=fixture_id('retired-suggestion:raw-mismatch');
update public.tag_suggestions set metadata=metadata||'{"review_resolution":{"policy":"editorial"}}' where id=fixture_id('retired-suggestion:resolved');
update public.tag_suggestions set metadata='[]' where id=fixture_id('retired-suggestion:array-metadata');
update public.tag_suggestions set tag_id=fixture_id('retired-term:obsolete-import') where id=fixture_id('retired-suggestion:tag-id');
insert into public.review_queue values('tag_suggestion',fixture_id('retired-suggestion:queue-hold'),'pending',null,'{"manual_hold":false}'),
 ('tag_suggestions',fixture_id('retired-suggestion:queue-actor'),'pending',fixture_id('editor'),'{}');
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('retired-case:'||s.id),'record',jsonb_build_object('queue_type','tags','id',s.id),
  jsonb_build_array(jsonb_build_object('queue_type','tags','id',s.id)) from public.tag_suggestions s
 where s.id in(select fixture_id('retired-suggestion:'||n) from unnest(array['accept','mixed','event','organization'])n);
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('queue_type','general-review','id',fixture_id('other-retired-finding')))
 where item->>'id'=fixture_id('retired-suggestion:mixed')::text;
\ir ../../migrations/20261215182146_review_retired_import_tags.sql

create function public.fixture_break_retired_cleanup() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('retired-suggestion:rollback') then
  update public.unified_tags set deprecation_reason='Unexpected mutation' where slug='obsolete-import';end if;return new;end$$;
create trigger fixture_break_retired_cleanup after update of status on public.tag_suggestions for each row execute function public.fixture_break_retired_cleanup();
do $$begin
 begin perform api_private.reconcile_retired_import_tags(100,false);raise exception 'Expected immutable-fact guard';
 exception when raise_exception then assert sqlerrm like 'Retired import cleanup changed existing facts %',sqlerrm;end;
 assert not exists(select 1 from public.admin_review_repairs where reason='retired_import_tag:v1');
 assert (select deprecation_reason='Existing retirement decision' from public.unified_tags where slug='obsolete-import');
end$$;
drop trigger fixture_break_retired_cleanup on public.tag_suggestions;
do $retired$
declare before_records jsonb;before_tags jsonb;before_graph jsonb;before_venue_graph jsonb;excluded jsonb;r jsonb;
begin
 assert api_private.reconcile_retired_import_tags(100,true)->>'redundant_proposals'='7';
 assert api_private.run_review_automatic_resolution(100,true)#>>'{retired_import_tags,redundant_proposals}'='5';
 -- A visibility change after preview must refuse retirement at apply time.
 update public.venues set safety_gated=true where id=fixture_id('retired:stale');
 select jsonb_agg(x order by x::text) into before_records from (
  select to_jsonb(v) x from public.venues v union all select to_jsonb(e) from public.events e union all select to_jsonb(o) from public.organizations o)q;
 select jsonb_agg(to_jsonb(t) order by id) into before_tags from public.unified_tags t;
 select jsonb_agg(to_jsonb(a) order by id) into before_graph from public.unified_tag_assignments a;
 select jsonb_agg(to_jsonb(a) order by id) into before_venue_graph from public.venue_tag_assignments a;
 select jsonb_agg(to_jsonb(s) order by id) into excluded from public.tag_suggestions s
  where s.id not in(select fixture_id('retired-suggestion:'||n) from unnest(array['accept','dry','mixed','event','organization','rollback'])n);
 r:=api_private.reconcile_retired_import_tags(100,false);
 assert r->>'redundant_proposals'='6' and r->>'cases_closed'='3',r::text;
 assert (select active from public.admin_review_cases where item->>'id'=fixture_id('retired-suggestion:mixed')::text);
 assert excluded=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s
  where s.id not in(select fixture_id('retired-suggestion:'||n) from unnest(array['accept','dry','mixed','event','organization','rollback'])n));
 assert before_records=(select jsonb_agg(x order by x::text) from (
  select to_jsonb(v) x from public.venues v union all select to_jsonb(e) from public.events e union all select to_jsonb(o) from public.organizations o)q);
 assert before_tags=(select jsonb_agg(to_jsonb(t) order by id) from public.unified_tags t);
 assert before_graph=(select jsonb_agg(to_jsonb(a) order by id) from public.unified_tag_assignments a);
 assert before_venue_graph=(select jsonb_agg(to_jsonb(a) order by id) from public.venue_tag_assignments a);
 assert api_private.reconcile_retired_import_tags(100,false)->>'redundant_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('retired:new-source'),null,'obsolete-import','{"origin":"imported-tag","raw_label":"obsolete-import","fingerprint":"same-import"}');
 assert not exists(select 1 from public.tag_suggestions where entity_id=fixture_id('retired:new-source'));
 perform api_private.queue_entity_tag('venue',fixture_id('retired:accept'),null,'obsolete-import','{"origin":"imported-tag","raw_label":"obsolete-import","fingerprint":"same-import"}');
 assert (select status='rejected' and metadata#>>'{review_resolution,human_reviewed}'='false' from public.tag_suggestions where id=fixture_id('retired-suggestion:accept'));
 update public.unified_tags set status='active',deprecation_reason=null where slug='obsolete-import';
 perform api_private.queue_entity_tag('venue',fixture_id('retired:accept'),null,'obsolete-import','{"origin":"imported-tag","raw_label":"obsolete-import","fingerprint":"same-import"}');
 assert (select status='pending' and reviewed_at is null and not metadata?'review_resolution' from public.tag_suggestions where id=fixture_id('retired-suggestion:accept'));
 perform api_private.queue_entity_tag('venue',fixture_id('retired:manual'),null,'obsolete-import','{"origin":"imported-tag","raw_label":"obsolete-import","fingerprint":"new-import"}');
 assert (select metadata?'manual_hold' and metadata->>'fingerprint'='same-import' from public.tag_suggestions where id=fixture_id('retired-suggestion:manual'));
 update public.admin_automations set enabled=false where slug='review_automatic_resolution';
 assert api_private.reconcile_retired_import_tags(100,false)->>'skipped'='paused';
 assert not has_function_privilege('authenticated','api_private.retired_import_tag(text,uuid,text,boolean)','execute');
 assert not has_function_privilege('anon','api_private.reconcile_retired_import_tags(integer,boolean)','execute');
 raise notice 'Retired import vocabulary: all three public entity types, 27 source/record/vocabulary refusals, unchanged facts/graphs/dictionary, stale visibility, atomic rollback, mixed cases, bounded recurring cleanup, producer suppression, restoration replay, manual preservation, pause and ACLs passed';
end $retired$;

insert into public.countries(id,code,name) values(fixture_id('unindexed:country'),'NZ','New Zealand');
insert into public.unified_tags(id,slug,name,status,publication_role,deprecation_reason,restoration_review_required,enrichment_status)
 select fixture_id('unindexed-tag:'||n),n,n,'deprecated',case when n='unindexed-retired-article' then 'article' else 'utility' end,
 'Existing retirement decision',n='unindexed-restoration',case when n='unindexed-dictionary-hold' then '{"manual_hold":false}'::jsonb else '{}'::jsonb end
 from unnest(array['unindexed-retired-utility','unindexed-retired-article','unindexed-restoration','unindexed-dictionary-hold'])n;
insert into public.venues(id,name,country_id,seo_indexable,review_status)
 select fixture_id('unindexed:'||n),'Unindexed fixture '||n,fixture_id('unindexed:country'),false,'approved'
 from unnest(array['accept','mixed','unknown-index','gated','cruising','archived','closed','merged','pending','held','human',
  'manual-added','manual','reviewed','queue-held','raw-mismatch','new-source'])n;
update public.venues set seo_indexable=null where id=fixture_id('unindexed:unknown-index');
update public.venues set safety_gated=true where id=fixture_id('unindexed:gated');
update public.venues set category='cruising' where id=fixture_id('unindexed:cruising');
update public.venues set review_status='archived' where id=fixture_id('unindexed:archived');
update public.venues set review_status='pending' where id=fixture_id('unindexed:pending');
update public.venues set closed_at=now() where id=fixture_id('unindexed:closed');
update public.venues set duplicate_of_id=fixture_id('unindexed:accept') where id=fixture_id('unindexed:merged');
update public.venues set field_provenance='{"tags":{"manual_hold":false}}' where id=fixture_id('unindexed:held');
update public.venues set field_provenance='{"tags":{"source":"human"}}' where id=fixture_id('unindexed:human');
update public.venues set enrichment_status=jsonb_set(enrichment_status,'{tagging_v1,manual_added}','["nz-venue","unindexed-retired-utility"]')
 where id=fixture_id('unindexed:manual-added');
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,reason,metadata,reviewed_by)
 select fixture_id('unindexed-suggestion:'||n||':'||label),'venue',v.id,label,'entity-tag-rules-v1','pending','Source evidence requires review',
 jsonb_build_object('origin','imported-tag','raw_label',case when n='raw-mismatch' then 'different' else label end,'fingerprint','unchanged-import')||
  case when n='manual' then '{"manual_hold":false}'::jsonb else '{}'::jsonb end,
 case when n='reviewed' then fixture_id('editor') end
 from public.venues v cross join lateral(select substring(v.name from 19) n)x
 cross join unnest(array['nz-venue','unindexed-retired-utility'])label
 where v.name like 'Unindexed fixture %' and n<>'new-source';
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('unindexed-extra:'||label),'venue',fixture_id('unindexed:accept'),label,'entity-tag-rules-v1','pending','Source evidence requires review',
 jsonb_build_object('origin','imported-tag','raw_label',label,'fingerprint','unchanged-import')
 from unnest(array['unindexed-retired-article','unindexed-restoration','unindexed-dictionary-hold'])label;
insert into public.review_queue(entity_type,entity_id,status,details)
 select 'tag_suggestion',id,'pending','{"manual_hold":false}'::jsonb from public.tag_suggestions
 where entity_id=fixture_id('unindexed:queue-held');
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('unindexed-case:'||s.id),'record',jsonb_build_object('queue_type','tags','id',s.id),
 jsonb_build_array(jsonb_build_object('queue_type','tags','id',s.id))||
 case when s.entity_id=fixture_id('unindexed:mixed') then jsonb_build_array(jsonb_build_object('queue_type','general-review','id',fixture_id('unindexed-other'))) else '[]'::jsonb end
 from public.tag_suggestions s join public.venues v on v.id=s.entity_id where v.name like 'Unindexed fixture %';
do $test$begin
 assert api_private.redundant_country_import_marker('venue',fixture_id('unindexed:accept'),'nz-venue') is null;
 assert api_private.retired_import_tag('venue',fixture_id('unindexed:accept'),'unindexed-retired-utility') is null;
end $test$;
\ir ../../migrations/99991797394151_review_unindexed_import_cleanup.sql
do $test$
declare before_records jsonb;before_tags jsonb;before_graph jsonb;before_venue_graph jsonb;excluded jsonb;r jsonb;
begin
 assert (select not enabled from public.admin_automations where slug='review_automatic_resolution');
 assert api_private.reconcile_country_import_markers(100,false)->>'skipped'='paused';
 assert api_private.reconcile_retired_import_tags(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_automatic_resolution';
 select jsonb_agg(to_jsonb(v) order by id) into before_records from public.venues v;
 select jsonb_agg(to_jsonb(t) order by id) into before_tags from public.unified_tags t;
 select jsonb_agg(to_jsonb(a) order by id) into before_graph from public.unified_tag_assignments a;
 select jsonb_agg(to_jsonb(a) order by id) into before_venue_graph from public.venue_tag_assignments a;
 select jsonb_agg(to_jsonb(s) order by id) into excluded from public.tag_suggestions s
 where s.id not in(select fixture_id('unindexed-suggestion:'||n||':'||label)
  from unnest(array['accept','mixed'])n cross join unnest(array['nz-venue','unindexed-retired-utility'])label);
 assert api_private.reconcile_country_import_markers(100,true)->>'redundant_proposals'='2';
 assert api_private.reconcile_retired_import_tags(100,true)->>'redundant_proposals'='2';
 r:=api_private.reconcile_country_import_markers(100,false);
 assert r->>'redundant_proposals'='2' and r->>'cases_closed'='1',r::text;
 r:=api_private.reconcile_retired_import_tags(100,false);
 assert r->>'redundant_proposals'='2' and r->>'cases_closed'='1',r::text;
 assert excluded=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s
  where s.id not in(select fixture_id('unindexed-suggestion:'||n||':'||label)
   from unnest(array['accept','mixed'])n cross join unnest(array['nz-venue','unindexed-retired-utility'])label));
 assert before_records=(select jsonb_agg(to_jsonb(v) order by id) from public.venues v);
 assert before_tags=(select jsonb_agg(to_jsonb(t) order by id) from public.unified_tags t);
 assert before_graph=(select jsonb_agg(to_jsonb(a) order by id) from public.unified_tag_assignments a);
 assert before_venue_graph=(select jsonb_agg(to_jsonb(a) order by id) from public.venue_tag_assignments a);
 assert (select bool_and(active) from public.admin_review_cases where item->>'id' in(
  fixture_id('unindexed-suggestion:mixed:nz-venue')::text,fixture_id('unindexed-suggestion:mixed:unindexed-retired-utility')::text));
 assert api_private.reconcile_country_import_markers(100,false)->>'redundant_proposals'='0';
 assert api_private.reconcile_retired_import_tags(100,false)->>'redundant_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('unindexed:new-source'),null,'nz-venue','{"origin":"imported-tag","raw_label":"nz-venue"}');
 perform api_private.queue_entity_tag('venue',fixture_id('unindexed:new-source'),null,'unindexed-retired-utility','{"origin":"imported-tag","raw_label":"unindexed-retired-utility"}');
 assert not exists(select 1 from public.tag_suggestions where entity_id=fixture_id('unindexed:new-source'));
 update public.venues set seo_indexable=true where id=fixture_id('unindexed:accept');
 perform api_private.queue_entity_tag('venue',fixture_id('unindexed:accept'),null,'nz-venue','{"origin":"imported-tag","raw_label":"nz-venue","fingerprint":"unchanged-import"}');
 assert (select status='rejected' from public.tag_suggestions where id=fixture_id('unindexed-suggestion:accept:nz-venue'));
 update public.venues set seo_indexable=false where id=fixture_id('unindexed:accept');
 perform api_private.queue_entity_tag('venue',fixture_id('unindexed:accept'),null,'nz-venue','{"origin":"imported-tag","raw_label":"nz-venue","fingerprint":"unchanged-import"}');
 perform api_private.queue_entity_tag('venue',fixture_id('unindexed:accept'),null,'unindexed-retired-utility','{"origin":"imported-tag","raw_label":"unindexed-retired-utility","fingerprint":"unchanged-import"}');
 assert (select bool_and(status='rejected') from public.tag_suggestions where id in(
  fixture_id('unindexed-suggestion:accept:nz-venue'),fixture_id('unindexed-suggestion:accept:unindexed-retired-utility'))),'Indexing toggle reopened technical imports';
 raise notice 'Unindexed imports: four exact technical retirements, semantic article/unknown-index/privacy/archival/manual/restoration holds preserved, unchanged records/indexing/vocabulary/both graphs, mixed-case preservation, bounded replay and producer suppression passed';
end $test$;

-- Expire archived-target proposals without using native semantic rejection.
alter table public.tag_suggestions add constraint tag_suggestions_status_check
 check(status in('pending','approved','rejected','auto_approved'));
select set_config('app.entity_tag_mode','legacy',true);
insert into public.venues(id,name,description,website,review_status,tags)
 select fixture_id('archived:'||n),'Historical room '||n,'Historical venue.','https://example.org/'||n,'archived',array['karaoke']
 from unnest(array['accept-import','accept-canonical','mixed','malformed','rollback','active','closed-active','private','cruising',
 'record-held','root-held','manual-added','source-held','queue-held','reviewer','reviewed-at','unknown-safety','wrong-origin','wrong-source','wrong-reason',
 'merged-record','metadata-unknown','new-source'])n;
select set_config('app.entity_tag_mode','',true);
update public.venues set review_status='approved' where id in(fixture_id('archived:active'),fixture_id('archived:closed-active'));
update public.venues set closed_at=now() where id=fixture_id('archived:closed-active');
update public.venues set safety_gated=true where id=fixture_id('archived:private');
update public.venues set safety_gated=null where id=fixture_id('archived:unknown-safety');
update public.venues set category='cruising' where id=fixture_id('archived:cruising');
update public.venues set duplicate_of_id=fixture_id('canonical') where id=fixture_id('archived:merged-record');
update public.venues set field_provenance='{"tags":{"manual_hold":false}}' where id=fixture_id('archived:record-held');
update public.venues set enrichment_status=enrichment_status||'{"manual_hold":true}' where id=fixture_id('archived:root-held');
update public.venues set enrichment_status=jsonb_set(enrichment_status,'{tagging_v1,manual_added}','["archived-import"]')
 where id=fixture_id('archived:manual-added');
update public.venues set enrichment_status=null where id=fixture_id('archived:metadata-unknown');
update public.unified_tag_assignments set assignment_source='manual',reviewed_at=now(),evidence='{"reviewer":"historical"}'
 where entity_id=fixture_id('archived:accept-canonical');
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,metadata)
 select fixture_id('archived-suggestion:'||n),'venue',fixture_id('archived:'||n),
 case when n in('accept-canonical','mixed','rollback') then (select id from public.unified_tags where slug='karaoke') end,
 case when n in('accept-canonical','mixed','rollback') then 'karaoke' else 'archived-import' end,
 'entity-tag-rules-v1','pending',0.7,'Source evidence requires review',
 jsonb_build_object('origin',case when n in('accept-canonical','mixed','rollback') then 'catalogue-source-copy' else 'imported-tag' end,
 'raw_label','archived-import','fingerprint','unchanged-archive-input')
 from unnest(array['accept-import','accept-canonical','mixed','malformed','rollback','active','closed-active','private','cruising',
 'record-held','root-held','manual-added','source-held','queue-held','reviewer','reviewed-at','unknown-safety','wrong-origin','wrong-source','wrong-reason',
 'merged-record','metadata-unknown'])n;
update public.tag_suggestions set metadata=metadata||'{"manual_review_required":false}' where id=fixture_id('archived-suggestion:source-held');
update public.tag_suggestions set reviewed_by=fixture_id('human') where id=fixture_id('archived-suggestion:reviewer');
update public.tag_suggestions set reviewed_at=now() where id=fixture_id('archived-suggestion:reviewed-at');
update public.tag_suggestions set metadata=metadata||'{"origin":"other"}' where id=fixture_id('archived-suggestion:wrong-origin');
update public.tag_suggestions set source='editor' where id=fixture_id('archived-suggestion:wrong-source');
update public.tag_suggestions set reason='Human request' where id=fixture_id('archived-suggestion:wrong-reason');
insert into public.review_queue values('tag_suggestion',fixture_id('archived-suggestion:queue-held'),'pending',null,'{"manual_hold":true}');
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('archived-case:'||n),'record',jsonb_build_object('queue_type','tags','id',fixture_id('archived-suggestion:'||n)),
 jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('archived-suggestion:'||n)))
 from unnest(array['accept-import','accept-canonical','mixed','malformed','rollback','active','closed-active','private','cruising',
 'record-held','root-held','manual-added','source-held','queue-held','reviewer','reviewed-at','unknown-safety','wrong-origin','wrong-source','wrong-reason',
 'merged-record','metadata-unknown'])n;
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('other-held')))
 where id=fixture_id('archived-case:mixed');
update public.admin_review_cases set members='{}' where id=fixture_id('archived-case:malformed');
create temp table archived_records_before as select id,md5(to_jsonb(v)::text) hash from public.venues v;
create temp table archived_unified_before as select * from public.unified_tag_assignments;
create temp table archived_venue_graph_before as select * from public.venue_tag_assignments;
create temp table archived_dictionary_before as select * from public.unified_tags;
create temp table archived_sources_before as select * from public.tag_suggestions;
do $$begin
 begin
  update public.tag_suggestions set status='rejected' where id=fixture_id('archived-suggestion:accept-canonical');
  assert not exists(select 1 from public.unified_tag_assignments where entity_id=fixture_id('archived:accept-canonical') and tag_id=(select id from public.unified_tags where slug='karaoke')),
   'Native semantic rejection did not remove historical assignment';
  raise exception 'Rollback native rejection demonstration';
 exception when raise_exception then assert sqlerrm='Rollback native rejection demonstration';end;
 assert not exists(select 1 from archived_unified_before b full join public.unified_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
end$$;
-- The real worklist/claim integration is exercised in the worklist fixture.
create function public.refresh_admin_review_worklist() returns jsonb language plpgsql as $$declare result jsonb;begin
 with classified as(select family,item from public.admin_review_cases)
 select jsonb_agg(context) into result from(select case when false then null::jsonb
  else null end context from classified raw) source_context;
 return result;end$$;
\ir ../../migrations/99991797398016_review_archived_tag_proposals.sql
\ir ../../migrations/99991797402449_review_owned_tag_source_closure.sql
create or replace function public.admin_review_item(text,uuid) returns jsonb language plpgsql as $$begin
 raise exception 'Owned source cleanup must not rebuild general review projection';end$$;
create function public.fixture_break_archived_cleanup() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('archived-suggestion:rollback') and new.status='superseded' then
  if current_setting('fixture.archived_source_injection',true)='true' then
   update public.tag_suggestions set metadata=metadata||'{"injected":true}' where id=new.id;
  else
   update public.unified_tag_assignments set assignment_context='Unexpected graph mutation' where entity_id=new.entity_id;
  end if;
 end if;return new;end$$;
create trigger fixture_break_archived_cleanup after update of status on public.tag_suggestions for each row execute function public.fixture_break_archived_cleanup();
do $$begin
 begin perform api_private.reconcile_archived_tag_proposals(100,false);raise exception 'Expected archived graph guard';
 exception when raise_exception then assert sqlerrm like 'Archived proposal cleanup changed historical facts %',sqlerrm;end;
 perform set_config('fixture.archived_source_injection','true',true);
 begin perform api_private.reconcile_archived_tag_proposals(100,false);raise exception 'Expected archived source guard';
 exception when raise_exception then assert sqlerrm like 'Archived proposal cleanup changed historical facts %',sqlerrm;end;
 perform set_config('fixture.archived_source_injection','false',true);
 assert not exists(select 1 from public.admin_review_repairs where reason='archived_tag_proposal:v1');
 assert not exists(select 1 from archived_sources_before b full join public.tag_suggestions a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from archived_unified_before b full join public.unified_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
end$$;
drop trigger fixture_break_archived_cleanup on public.tag_suggestions;
do $archived_proposals$
declare result jsonb;n text;preview_count integer;restoration_context jsonb;
begin
 result:=api_private.reconcile_archived_tag_proposals(100,true);preview_count:=(result->>'superseded_proposals')::integer;
 assert preview_count>=5;
 assert not exists(select 1 from archived_sources_before b full join public.tag_suggestions a using(id) where to_jsonb(b) is distinct from to_jsonb(a)), 'Preview changed sources';
 update public.admin_automations set enabled=false where slug='review_automatic_resolution';
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_automatic_resolution';
 result:=api_private.reconcile_archived_tag_proposals(100,false);
 assert (result->>'superseded_proposals')::integer=preview_count;
 foreach n in array array['accept-import','accept-canonical','mixed','malformed','rollback'] loop
  assert (select status='superseded' and reviewed_by is null and metadata#>>'{review_resolution,human_reviewed}'='false'
   from public.tag_suggestions where id=fixture_id('archived-suggestion:'||n)),format('Archived proposal not superseded: %s',n);
 end loop;
 foreach n in array array['active','closed-active','private','cruising','record-held','root-held','manual-added','source-held','queue-held','reviewer','reviewed-at',
  'unknown-safety','wrong-origin','wrong-source','wrong-reason','merged-record','metadata-unknown'] loop
  assert (select status='pending' from public.tag_suggestions where id=fixture_id('archived-suggestion:'||n)),format('Protected archive source changed: %s',n);
  assert (select active from public.admin_review_cases where id=fixture_id('archived-case:'||n));
 end loop;
 assert (select active from public.admin_review_cases where id=fixture_id('archived-case:mixed'));
 assert (select active from public.admin_review_cases where id=fixture_id('archived-case:malformed'));
 assert not exists(select 1 from public.admin_review_cases where id in(fixture_id('archived-case:accept-import'),fixture_id('archived-case:accept-canonical'),fixture_id('archived-case:rollback')) and active);
 assert not exists(select 1 from archived_records_before b join public.venues v using(id) where b.hash<>md5(to_jsonb(v)::text)), 'Historical record changed';
 assert not exists(select 1 from archived_unified_before b full join public.unified_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a)), 'Historical reviewed assignment changed';
 assert not exists(select 1 from archived_venue_graph_before b full join public.venue_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from archived_dictionary_before b full join public.unified_tags a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'superseded_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('archived:new-source'),null,'new-archived-label','{"origin":"imported-tag","fingerprint":"new"}');
 perform api_private.queue_entity_tag('venue',fixture_id('archived:new-source'),(select id from public.unified_tags where slug='karaoke'),'karaoke','{"origin":"catalogue-source-copy","fingerprint":"new"}');
 assert not exists(select 1 from public.tag_suggestions where entity_id=fixture_id('archived:new-source')), 'New obsolete source created';
 perform api_private.queue_entity_tag('venue',fixture_id('archived:new-source'),null,'held-archived-label',
  '{"origin":"imported-tag","manual_hold":true,"fingerprint":"new"}');
 assert (select status='pending' from public.tag_suggestions where entity_id=fixture_id('archived:new-source') and suggested_tag_name='held-archived-label'),
  'Producer suppressed explicit review hold';
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'superseded_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('archived:accept-canonical'),(select id from public.unified_tags where slug='karaoke'),'karaoke','{"origin":"catalogue-source-copy","fingerprint":"unchanged-archive-input"}');
 assert (select status='superseded' from public.tag_suggestions where id=fixture_id('archived-suggestion:accept-canonical'));
 assert api_private.tag_proposal_lifecycle_context(fixture_id('archived-suggestion:accept-canonical')) is null;
 update public.venues set review_status='approved' where id=fixture_id('archived:accept-canonical');
 perform api_private.queue_entity_tag('venue',fixture_id('archived:accept-canonical'),(select id from public.unified_tags where slug='karaoke'),'karaoke','{"origin":"catalogue-source-copy","fingerprint":"unchanged-archive-input"}');
 assert (select status='pending' and reviewed_at is null from public.tag_suggestions where id=fixture_id('archived-suggestion:accept-canonical')), 'Restoration failed to reopen for fresh checks';
 restoration_context:=api_private.tag_proposal_lifecycle_context(fixture_id('archived-suggestion:accept-canonical'));
 assert restoration_context is not null;
 perform api_private.queue_entity_tag('venue',fixture_id('archived:accept-canonical'),(select id from public.unified_tags where slug='karaoke'),'karaoke','{"origin":"catalogue-source-copy","fingerprint":"unchanged-archive-input"}');
 assert restoration_context=api_private.tag_proposal_lifecycle_context(fixture_id('archived-suggestion:accept-canonical')), 'Producer replay churned lifecycle context';
 update public.venues set review_status='archived' where id=fixture_id('archived:accept-canonical');
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'superseded_proposals'='1';
 update public.venues set review_status='approved' where id=fixture_id('archived:accept-canonical');
 perform api_private.queue_entity_tag('venue',fixture_id('archived:accept-canonical'),(select id from public.unified_tags where slug='karaoke'),'karaoke','{"origin":"catalogue-source-copy","fingerprint":"unchanged-archive-input"}');
 assert restoration_context<>api_private.tag_proposal_lifecycle_context(fixture_id('archived-suggestion:accept-canonical')), 'Second restoration reused blocked-job context';
 assert not exists(select 1 from archived_unified_before b full join public.unified_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a)), 'Reopening changed historical assignments';
 assert api_private.run_review_automatic_resolution(0,true)?'archived_tag_proposals';
 assert not has_function_privilege('authenticated','api_private.reconcile_archived_tag_proposals(integer,boolean)','execute');
 assert not has_function_privilege('anon','api_private.archived_tag_target(text,uuid,text,boolean)','execute');
 begin perform api_private.reconcile_archived_tag_proposals(101,false);raise exception 'Invalid batch accepted';
 exception when raise_exception then assert sqlerrm='Invalid archived proposal batch';end;
 raise notice 'Archived proposals: native rejection contrast, supersession with unchanged historical records/reviewed assignments/both graphs/dictionary, graph-mutation rollback, 17 preservation cases, mixed/malformed membership, bounded preview/replay, pause, producer suppression, restoration and ACLs passed';
end $archived_proposals$;
-- Exercise all three rejection paths after the optimization too. The source
-- projection above deliberately throws, while native source triggers still run.
insert into public.unified_tags(id,slug,name,status,publication_role,publication_role_reviewed_at,
 canonical_entity_type,canonical_entity_id,canonical_entity_reviewed_at,restoration_review_required)
 values(fixture_id('owned-location-tag'),'owned-location','Known location','active','entity_redirect',now(),
 'country',fixture_id('unindexed:country'),now(),false);
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,reason,metadata)
 values(fixture_id('owned-location-source'),'venue',fixture_id('unindexed:accept'),'owned-location','entity-tag-rules-v1','pending',
 'Source evidence requires review','{"origin":"imported-tag","raw_label":"owned-location"}');
create temp table owned_source_replay as
 select 'country' policy,fixture_id('unindexed-suggestion:accept:nz-venue') id
 union all select 'retired',fixture_id('unindexed-suggestion:accept:unindexed-retired-utility')
 union all select 'location',fixture_id('owned-location-source')
 order by policy,id;
update public.tag_suggestions s set status='pending',reviewed_at=null,
 reason='Source evidence requires review',metadata=s.metadata-'review_resolution'
 from owned_source_replay r where s.id=r.id;
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('owned-source-case:'||r.id),'record',jsonb_build_object('queue_type','tags','id',r.id),
 jsonb_build_array(jsonb_build_object('queue_type','tags','id',r.id)) from owned_source_replay r;
create temp table owned_records_before as select id,md5(to_jsonb(v)::text) hash from public.venues v;
create temp table owned_tags_before as select * from public.unified_tags;
create temp table owned_unified_before as select * from public.unified_tag_assignments;
create temp table owned_venue_graph_before as select * from public.venue_tag_assignments;
do $$begin
 perform api_private.reconcile_redundant_location_tags(100,false);
 perform api_private.reconcile_country_import_markers(100,false);
 perform api_private.reconcile_retired_import_tags(100,false);
 assert not exists(select 1 from owned_source_replay r join public.tag_suggestions s using(id) where s.status<>'rejected');
 assert not exists(select 1 from owned_source_replay r join public.admin_review_cases c on c.id=fixture_id('owned-source-case:'||r.id) where c.active);
 assert not exists(select 1 from owned_records_before b join public.venues v using(id) where b.hash<>md5(to_jsonb(v)::text));
 assert not exists(select 1 from owned_tags_before b full join public.unified_tags a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from owned_unified_before b full join public.unified_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from owned_venue_graph_before b full join public.venue_tag_assignments a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 raise notice 'Owned-source closures: all four native paths avoid general projection; post-trigger source corruption and graph corruption roll back; records, dictionary and graphs preserved';
end$$;

-- Real dictionary guard and case reconciler exercise the authenticated copy path.
alter table public.unified_tags add column short_description text,add column long_description text,
 add column human_reviewed boolean default false,add column updated_at timestamptz default now();
alter table public.admin_review_cases add column required_role public.app_role default 'admin';
create table public.tag_change_log(tag_id uuid,action_type text,before_data jsonb,after_data jsonb,actor text);
create table public.ai_suggestions(id uuid primary key,suggestion_type text,entity_type text,entity_id uuid,locale text,
 proposed_value jsonb,current_value jsonb,status text,review_notes text,expires_at timestamptz,
 applied_at timestamptz,approved_at timestamptz,reviewer_id uuid);
create function public.has_any_role_jwt(public.app_role[]) returns boolean language sql as $$select public.has_role_jwt('admin')$$;
create function public.review_case_can_read(public.app_role) returns boolean language sql as $$select public.has_role_jwt('admin')$$;
create or replace function public.admin_review_item(text,uuid) returns jsonb language plpgsql as $$begin
 if $2=public.fixture_id('copy-source:case-failure') then raise exception 'Injected case failure';end if;
 return (select to_jsonb(s) from public.ai_suggestions s where s.id=$2 and s.status in('pending','approved') and s.applied_at is null);
end$$;
\ir :native_tag_copy_functions
create trigger fixture_native_dictionary_guard after update on public.unified_tags for each row execute function public.log_unified_tag_change();
insert into public.unified_tags(id,name,slug,description,human_reviewed)
 values(fixture_id('blank-actor-probe'),'Blank actor probe','blank-actor-probe','Original',true);
do $$begin
 begin
  perform set_config('app.actor','',true);
  update public.unified_tags set description='Unattributed edit' where id=fixture_id('blank-actor-probe');
  assert (select description='Unattributed edit' from public.unified_tags where id=fixture_id('blank-actor-probe'));
  raise exception 'Rollback empty actor guard demonstration';
 exception when raise_exception then assert sqlerrm='Rollback empty actor guard demonstration';end;
end$$;
\ir ../../migrations/99991797402902_review_atomic_tag_description.sql
do $$declare actor text;begin
 foreach actor in array array['','   ','system:fixture'] loop
  begin
   perform set_config('app.actor',actor,true);
   update public.unified_tags set description='Unattributed edit' where id=fixture_id('blank-actor-probe');
   raise exception 'Unattributed reviewed dictionary write accepted';
  exception when raise_exception then assert sqlerrm like 'human_reviewed tag % cannot be modified by system:%',sqlerrm;end;
 end loop;
 assert (select description='Original' from public.unified_tags where id=fixture_id('blank-actor-probe'));
end$$;
insert into public.admin_review_sources values('tag-enrichment',true,null,null);
insert into public.unified_tags(id,name,slug,description,short_description,long_description,human_reviewed)
 select fixture_id('copy-tag:'||n),n,'copy-'||n,'Original','Original','Original',true
 from unnest(array['description','short_description','long_description','stale','rejected','superseded','expired','proposal-changed',
 'notes-changed','missing-capture','merged','retired','source-failure','case-failure','already-current'])n;
insert into public.ai_suggestions(id,suggestion_type,entity_type,entity_id,proposed_value,current_value,status)
 select fixture_id('copy-source:'||n),'description','unified_tags',fixture_id('copy-tag:'||n),
 jsonb_build_object('field',case when n in('short_description','long_description') then n else 'description' end,'value','Reviewed'),
 '{"value":"Original"}','pending'
 from unnest(array['description','short_description','long_description','stale','rejected','superseded','expired','proposal-changed',
 'notes-changed','missing-capture','merged','retired','source-failure','case-failure','already-current'])n;
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('copy-case:'||s.id),'record',jsonb_build_object('queue_type','tag-enrichment','id',s.id),
 jsonb_build_array(jsonb_build_object('queue_type','tag-enrichment','id',s.id)) from public.ai_suggestions s;
select set_config('app.actor','user:fixture-setup',true);
update public.unified_tags set description='Newer text' where id=fixture_id('copy-tag:stale');
update public.unified_tags set description='Reviewed' where id=fixture_id('copy-tag:already-current');
update public.unified_tags set merged_into_id=fixture_id('canonical') where id=fixture_id('copy-tag:merged');
update public.unified_tags set status='deprecated' where id=fixture_id('copy-tag:retired');
update public.unified_tags set long_description=null where id=fixture_id('copy-tag:long_description');
update public.ai_suggestions set current_value='{"value":null}' where id=fixture_id('copy-source:long_description');
update public.ai_suggestions set status='approved' where id=fixture_id('copy-source:short_description');
update public.ai_suggestions set status='rejected' where id=fixture_id('copy-source:rejected');
update public.ai_suggestions set status='superseded' where id=fixture_id('copy-source:superseded');
update public.ai_suggestions set expires_at=now()-interval '1 day' where id=fixture_id('copy-source:expired');
update public.ai_suggestions set current_value=null where id=fixture_id('copy-source:missing-capture');
update public.ai_suggestions set review_notes='New hold' where id=fixture_id('copy-source:notes-changed');
create function public.fixture_fail_copy_source() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('copy-source:source-failure') then raise exception 'Injected source failure';end if;return new;end$$;
create trigger fixture_fail_copy_source after update on public.ai_suggestions for each row execute function public.fixture_fail_copy_source();
select set_config('app.actor','system:fixture',true);
create temp table copy_records_before as select * from public.unified_tags;
create temp table copy_sources_before as select * from public.ai_suggestions;
create temp table copy_cases_before as select * from public.admin_review_cases;
do $copy$
declare n text;s public.ai_suggestions;result jsonb;log_count integer;record_before jsonb;
begin
 begin update public.unified_tags set description='Unattributed machine edit' where id=fixture_id('copy-tag:description');
  raise exception 'Native reviewed dictionary guard missing';
 exception when raise_exception then assert sqlerrm like 'human_reviewed tag % cannot be modified by system:fixture';end;
 begin perform public.admin_review_apply_tag_description(fixture_id('copy-source:description'),fixture_id('copy-tag:description'),'{}','{}',null);
  raise exception 'Internal actor accepted';exception when insufficient_privilege then null;end;
 perform set_config('test.uid',fixture_id('copy-human')::text,true);
 begin perform public.admin_review_apply_tag_description(fixture_id('copy-source:description'),fixture_id('copy-tag:description'),'{}','{}',null);
  raise exception 'Nonadmin accepted';exception when insufficient_privilege then null;end;
 perform set_config('test.admin','true',true);
 foreach n in array array['stale','rejected','superseded','expired','proposal-changed','notes-changed','missing-capture','merged','retired','source-failure','case-failure'] loop
  select * into s from public.ai_suggestions where id=fixture_id('copy-source:'||n);
  begin
   perform public.admin_review_apply_tag_description(s.id,s.entity_id,case when n='proposal-changed' then '{"field":"description","value":"Old preview"}'::jsonb else s.proposed_value end,s.current_value,null);
   raise exception 'Unsafe copy accepted: %',n;
  exception when serialization_failure then assert n not in('missing-capture','source-failure','case-failure');
   when raise_exception then
    assert (n='missing-capture' and sqlerrm='Description proposal needs valid text and a captured original value')
     or (n='source-failure' and sqlerrm='Injected source failure') or(n='case-failure' and sqlerrm='Injected case failure'),sqlerrm;
  end;
  assert (select to_jsonb(t) from public.unified_tags t where id=s.entity_id)=(select to_jsonb(t) from copy_records_before t where id=s.entity_id),n;
  assert (select to_jsonb(v) from public.ai_suggestions v where id=s.id)=(select to_jsonb(v) from copy_sources_before v where id=s.id),n;
  assert (select to_jsonb(c) from public.admin_review_cases c where id=fixture_id('copy-case:'||s.id))=(select to_jsonb(c) from copy_cases_before c where id=fixture_id('copy-case:'||s.id)),n;
  assert not exists(select 1 from public.admin_review_repairs where reason='review_tag_description:v1' and entity_id=s.id);
  assert not exists(select 1 from public.tag_change_log where tag_id=s.entity_id and actor='user:'||fixture_id('copy-human')::text);
  assert current_setting('app.actor')='system:fixture';
 end loop;
 foreach n in array array['short_description','long_description','already-current'] loop
  select * into s from public.ai_suggestions where id=fixture_id('copy-source:'||n);
  select to_jsonb(t) into record_before from public.unified_tags t where id=s.entity_id;
  result:=public.admin_review_apply_tag_description(s.id,s.entity_id,s.proposed_value,s.current_value,null,'Checked source');
  assert result->>'ok'='true' and result->>'status'='applied';
  assert (select status='applied' and reviewer_id=fixture_id('copy-human') and applied_at is not null from public.ai_suggestions where id=s.id);
  assert (select to_jsonb(t)-array[s.proposed_value->>'field','updated_at','human_reviewed'] from public.unified_tags t where id=s.entity_id)=record_before-array[s.proposed_value->>'field','updated_at','human_reviewed'];
  assert not(select active from public.admin_review_cases where id=fixture_id('copy-case:'||s.id));
  assert (select count(*)=1 from public.admin_review_repairs where reason='review_tag_description:v1' and entity_id=s.id);
  select count(*) into log_count from public.tag_change_log;
  result:=public.admin_review_apply_tag_description(s.id,s.entity_id,s.proposed_value,s.current_value,null,'Checked source');
  assert result->>'already_applied'='true';
  assert log_count=(select count(*) from public.tag_change_log),'Retry wrote dictionary again';
  assert current_setting('app.actor')='system:fixture';
 end loop;
 select * into s from public.ai_suggestions where id=fixture_id('copy-source:source-failure');
 begin
  perform public.admin_review_apply_tag_description(s.id,fixture_id('different-target'),s.proposed_value,s.current_value,null);
  raise exception 'Changed target accepted';exception when serialization_failure then null;end;
 assert not exists(select 1 from public.tag_change_log where after_data->>'description'='Reviewed' and actor<>'user:'||fixture_id('copy-human')::text and actor<>'user:fixture-setup');
 assert not has_function_privilege('anon','public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text)','execute');
 assert not has_function_privilege('service_role','public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text)','execute');
 assert not has_function_privilege('anon','api_private.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text)','execute');
 assert not has_function_privilege('service_role','api_private.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text)','execute');
 assert not(select prosecdef from pg_proc where oid='public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text)'::regprocedure);
 raise notice 'Atomic glossary copy: real reviewed-record guard and case reconciler, three text fields, exact preview/current/notes/terminal/expiry/merged guards, human identity, source/case failure rollback, preserved fields, actor restoration, idempotent retry and ACLs passed';
end $copy$;
grant usage on schema api_private to authenticated;
set local role authenticated;
select public.admin_review_apply_tag_description(public.fixture_id('copy-source:description'),public.fixture_id('copy-tag:description'),
 '{"field":"description","value":"Reviewed"}','{"value":"Original"}',null,'Checked through authenticated wrapper');
reset role;
do $$begin
 assert (select description='Reviewed' from public.unified_tags where id=fixture_id('copy-tag:description'));
 assert (select status='applied' and reviewer_id=fixture_id('copy-human') from public.ai_suggestions where id=fixture_id('copy-source:description'));
 assert not(select active from public.admin_review_cases where id=fixture_id('copy-case:'||fixture_id('copy-source:description')));
 assert exists(select 1 from public.tag_change_log where tag_id=fixture_id('copy-tag:description') and actor='user:'||fixture_id('copy-human')::text);
 assert current_setting('app.actor')='system:fixture';
 raise notice 'Authenticated invoker wrapper reaches guarded private transaction without table grants';
end$$;
-- Unmappable hints retire without removing native/historical assignments.
select set_config('test.uid','',true),set_config('test.admin','false',true);
alter table public.admin_review_cases add column case_key text;
create unique index on public.admin_review_cases(case_key);
alter table public.admin_automations add column name text,add column description text,add column managed_by text,
 add column trigger jsonb,add column schedule text,add column action jsonb,add column lifecycle_state text,
 add column updated_at timestamptz;
create unique index on public.admin_automations(slug);
create function public.admin_automation_effective_command(text,text) returns text language sql as $$select $2$$;
\ir ../../migrations/99991797413989_review_unmapped_import_hints.sql
truncate api_private.unmapped_import_tag_checks;
insert into public.venues(id,name,description,website)
 select fixture_id('unmapped:'||n),'Fixture '||n,'Public room.','https://example.org/'||n from unnest(array[
 'accept','source-held','case-held','member-held','mixed','malformed','private','record-held','manual-added','queue-held','reviewer','reviewed-at',
 'wrong-origin','wrong-source','wrong-reason','bad-label','mapped','rollback','represented','rejected','producer','grouped','leased'])n;
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('unmapped-source:'||n),'venue',fixture_id('unmapped:'||n),null,'unmapped-fixture-'||n,
 'entity-tag-rules-v1','pending','Source evidence requires review',
 jsonb_build_object('origin','imported-tag','raw_label','unmapped-fixture-'||n,'fingerprint','original') from unnest(array[
 'accept','source-held','case-held','member-held','mixed','malformed','private','record-held','manual-added','queue-held','reviewer','reviewed-at',
 'wrong-origin','wrong-source','wrong-reason','bad-label','mapped','rollback','represented','rejected','grouped','leased'])n;
insert into public.admin_review_cases(id,case_key,family,item,members)
 select fixture_id('unmapped-case:'||n),'tags:'||fixture_id('unmapped-source:'||n),'record',
 jsonb_build_object('queue_type','tags','id',fixture_id('unmapped-source:'||n),'meta','{}'::jsonb,'risk_flags','{}'::jsonb),
 jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('unmapped-source:'||n),'meta','{}'::jsonb,'title','Full native projection'))
 from unnest(array['accept','source-held','case-held','member-held','mixed','malformed','private','record-held','manual-added','queue-held',
 'reviewer','reviewed-at','wrong-origin','wrong-source','wrong-reason','bad-label','mapped','rollback','represented','rejected','grouped','leased'])n;
update public.tag_suggestions set metadata=metadata||'{"manual_hold":false}' where id=fixture_id('unmapped-source:source-held');
update public.admin_review_cases set item=item||'{"risk_flags":{"manual_hold":false}}' where id=fixture_id('unmapped-case:case-held');
update public.admin_review_cases set members=jsonb_set(members,'{0,meta}','{"force_review":false}') where id=fixture_id('unmapped-case:member-held');
update public.admin_review_cases set members=members||members where id=fixture_id('unmapped-case:mixed');
update public.admin_review_cases set members='{}' where id=fixture_id('unmapped-case:malformed');
update public.admin_review_cases set case_key='grouped:elsewhere',family='venue' where id=fixture_id('unmapped-case:grouped');
insert into public.admin_review_automation_jobs(case_id,status,lease_expires_at)
 values(fixture_id('unmapped-case:leased'),'running',now()+interval '5 minutes');
update public.venues set safety_gated=true where id=fixture_id('unmapped:private');
update public.venues set field_provenance='{"tags":{"human_reviewed":false}}' where id=fixture_id('unmapped:record-held');
update public.venues set enrichment_status=jsonb_set(enrichment_status,'{tagging_v1,manual_added}','["unmapped-fixture-manual-added"]') where id=fixture_id('unmapped:manual-added');
insert into public.review_queue values('tag_suggestion',fixture_id('unmapped-source:queue-held'),'pending',null,'{"manual_hold":false}');
update public.tag_suggestions set reviewed_by=fixture_id('human') where id=fixture_id('unmapped-source:reviewer');
update public.tag_suggestions set reviewed_at=now() where id=fixture_id('unmapped-source:reviewed-at');
update public.tag_suggestions set metadata=metadata||'{"origin":"human"}' where id=fixture_id('unmapped-source:wrong-origin');
update public.tag_suggestions set source='human' where id=fixture_id('unmapped-source:wrong-source');
update public.tag_suggestions set reason='Check this' where id=fixture_id('unmapped-source:wrong-reason');
update public.tag_suggestions set metadata=metadata||'{"raw_label":"Different label"}' where id=fixture_id('unmapped-source:bad-label');
update public.tag_suggestions set tag_id=(select id from public.unified_tags where slug='karaoke') where id=fixture_id('unmapped-source:mapped');
insert into public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,reviewed_at,evidence)
 select id,fixture_id('unmapped:accept'),'venues','manual',now(),'{"reviewer":"historical"}' from public.unified_tags where slug='karaoke';
create temp table unmapped_records_before as select id,md5(to_jsonb(v)::text) hash from public.venues v;
create temp table unmapped_sources_before as select * from public.tag_suggestions;
create temp table unmapped_graph_before as select * from public.unified_tag_assignments;
create temp table unmapped_venue_graph_before as select * from public.venue_tag_assignments;
create temp table unmapped_dictionary_before as select * from public.unified_tags;
create function public.fixture_break_unmapped_cleanup() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('unmapped-source:rollback') and new.status='superseded' then
  update public.tag_suggestions set metadata=metadata||'{"injected":true}' where id=new.id;
 end if;return null;end$$;
create trigger fixture_break_unmapped_cleanup after update of status on public.tag_suggestions for each row execute function public.fixture_break_unmapped_cleanup();
do $$begin
 begin perform api_private.reconcile_unmapped_import_tags(100,false);raise exception 'Expected source guard';
 exception when raise_exception then assert sqlerrm like 'Unmapped hint cleanup changed protected facts %',sqlerrm;end;
 assert not exists(select 1 from public.admin_review_repairs where reason='unmapped_import_tag:v1');
 assert not exists(select 1 from unmapped_sources_before b full join public.tag_suggestions a using(id) where to_jsonb(a) is distinct from to_jsonb(b));
end$$;
drop trigger fixture_break_unmapped_cleanup on public.tag_suggestions;
do $unmapped$
declare result jsonb;n text;preview integer;source_before jsonb;marker jsonb;
begin
 result:=api_private.reconcile_unmapped_import_tags(100,true);preview:=(result->>'superseded_proposals')::integer;
 assert preview=4,result::text;
 assert not exists(select 1 from unmapped_sources_before b full join public.tag_suggestions a using(id) where to_jsonb(a) is distinct from to_jsonb(b));
 update public.admin_automations set enabled=false where slug='review_unmapped_import_tags';
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_unmapped_import_tags';
 assert api_private.reconcile_unmapped_import_tags(0,false)->>'items_examined'='0';
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'superseded_proposals'='4' and result->>'cases_closed'='4',result::text;
 foreach n in array array['accept','rollback','represented','rejected'] loop
  assert (select status='superseded' and tag_id is null and reviewed_by is null
   and metadata#>>'{review_resolution,human_reviewed}'='false' from public.tag_suggestions where id=fixture_id('unmapped-source:'||n)),n;
  assert not(select active from public.admin_review_cases where id=fixture_id('unmapped-case:'||n)),n;
 end loop;
 foreach n in array array['source-held','case-held','member-held','mixed','malformed','private','record-held','manual-added','queue-held',
  'reviewer','reviewed-at','wrong-origin','wrong-source','wrong-reason','bad-label','mapped','grouped','leased'] loop
  assert (select status='pending' from public.tag_suggestions where id=fixture_id('unmapped-source:'||n)),n;
  assert (select active from public.admin_review_cases where id=fixture_id('unmapped-case:'||n)),n;
 end loop;
 assert not exists(select 1 from unmapped_records_before b join public.venues v using(id) where b.hash<>md5(to_jsonb(v)::text));
 assert not exists(select 1 from unmapped_graph_before b full join public.unified_tag_assignments a using(id) where to_jsonb(a) is distinct from to_jsonb(b));
 assert not exists(select 1 from unmapped_venue_graph_before b full join public.venue_tag_assignments a using(id) where to_jsonb(a) is distinct from to_jsonb(b));
 assert not exists(select 1 from unmapped_dictionary_before b full join public.unified_tags a using(id) where to_jsonb(a) is distinct from to_jsonb(b));
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'items_examined'='0';
 select to_jsonb(s) into source_before from public.tag_suggestions s where id=fixture_id('unmapped-source:accept');
 perform api_private.queue_entity_tag('venue',fixture_id('unmapped:accept'),null,'unmapped-fixture-accept',
  '{"origin":"imported-tag","raw_label":"unmapped-fixture-accept","fingerprint":"updated"}');
 assert source_before=(select to_jsonb(s) from public.tag_suggestions s where id=fixture_id('unmapped-source:accept')),'Producer revived retired hint';
 perform api_private.queue_entity_tag('venue',fixture_id('unmapped:producer'),null,'unmapped-fixture-producer',
  '{"origin":"imported-tag","raw_label":"unmapped-fixture-producer","fingerprint":"original"}');
 assert api_private.reconcile_unmapped_import_tags(1,false)->>'superseded_proposals'='1','Future producer hint not retired';
 -- Approved aliases use the native resolver and existing governed rule; no glossary creation by cleanup.
 insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status)
  select id,'unmapped-fixture-'||label,'unmapped-fixture-'||label,'pending' from public.unified_tags
  cross join unnest(array['accept','rollback','represented','rejected','producer'])label where slug='karaoke';
 insert into public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source)
  select id,fixture_id('unmapped:represented'),'venues','manual' from public.unified_tags where slug='karaoke';
 insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,reviewed_by)
  select 'venue',fixture_id('unmapped:rejected'),id,'Prior human removal','manual','rejected',fixture_id('human') from public.unified_tags where slug='karaoke';
 update api_private.unmapped_import_tag_checks set next_check_at=now();
 assert api_private.reconcile_unmapped_import_tags(100,true)->>'reopened_proposals'='0','Unapproved alias reopened hint';
 update public.tag_aliases set review_status='approved' where alias_slug like 'unmapped-fixture-%';
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'reopened_proposals'='2',result::text; -- rollback + producer; accept already assigned.
 foreach n in array array['accept','represented','rejected'] loop
  assert (select status='superseded' from public.tag_suggestions where id=fixture_id('unmapped-source:'||n)),n;
 end loop;
 assert (select status='pending' and tag_id=(select id from public.unified_tags where slug='karaoke') and reviewed_at is null and reviewed_by is null
  from public.tag_suggestions where id=fixture_id('unmapped-source:rollback'));
 marker:=api_private.tag_proposal_lifecycle_context(fixture_id('unmapped-source:rollback'));
 assert marker#>>'{tag_target_lifecycle,policy}'='unmapped_import_tag:v1';
 perform api_private.queue_entity_tag('venue',fixture_id('unmapped:rollback'),null,'unmapped-fixture-rollback',
  '{"origin":"imported-tag","raw_label":"unmapped-fixture-rollback","fingerprint":"updated"}');
 assert marker=api_private.tag_proposal_lifecycle_context(fixture_id('unmapped-source:rollback')),'Producer changed lifecycle on no-op';
 assert (select tag_id=(select id from public.unified_tags where slug='karaoke') from public.tag_suggestions where id=fixture_id('unmapped-source:rollback'));
 assert not exists(select 1 from public.unified_tag_assignments where entity_id in(fixture_id('unmapped:rollback'),fixture_id('unmapped:producer'))),'Mapping assigned tag without review';
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'reopened_proposals'='0';
 perform set_config('test.uid',fixture_id('human')::text,true);
 begin perform api_private.reconcile_unmapped_import_tags(1,false);raise exception 'Actor accepted';
 exception when raise_exception then assert sqlerrm='Internal actor required';end;
 perform set_config('test.uid','',true);
 assert not has_table_privilege('service_role','api_private.unmapped_import_tag_checks','select');
 assert not has_function_privilege('authenticated','api_private.reconcile_unmapped_import_tags(integer,boolean)','execute');
 raise notice 'Unmapped import hints: native assignments preserved, source corruption rollback, full projected members, holds, caps, pause, replay, producer suppression, approved mapping reopening and ACLs passed';
end $unmapped$;
-- Native label trimming must not require rewriting captured import evidence.
insert into public.venues(id,name,description,website)
 values(fixture_id('unmapped:whitespace'),'Fixture whitespace','Public room.','https://example.org/whitespace');
select api_private.queue_entity_tag('venue',fixture_id('unmapped:whitespace'),null,'unmapped-whitespace',
 '{"origin":"imported-tag","raw_label":"  unmapped-whitespace  ","fingerprint":"captured"}');
do $$begin
 assert api_private.reconcile_unmapped_import_tags(100,true)->>'superseded_proposals'='0','Original mismatch no longer reproduced';
end$$;
\ir ../../migrations/99991797420984_review_import_label_whitespace.sql
update api_private.unmapped_import_tag_checks set next_check_at=now()
 where suggestion_id in(fixture_id('unmapped-source:bad-label'),
  (select id from public.tag_suggestions where entity_id=fixture_id('unmapped:whitespace')));
do $$declare before_record jsonb;before_source jsonb;result jsonb;begin
 select to_jsonb(v) into before_record from public.venues v where id=fixture_id('unmapped:whitespace');
 select to_jsonb(s) into before_source from public.tag_suggestions s where entity_id=fixture_id('unmapped:whitespace');
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'superseded_proposals'='1',result::text;
 assert (select status='superseded' and metadata->>'raw_label'='  unmapped-whitespace  ' and reviewed_by is null
  from public.tag_suggestions where entity_id=fixture_id('unmapped:whitespace'));
 assert (select to_jsonb(v) from public.venues v where id=fixture_id('unmapped:whitespace'))=before_record;
 assert (select to_jsonb(s)-array['status','reason','reviewed_at','metadata'] from public.tag_suggestions s
  where entity_id=fixture_id('unmapped:whitespace'))=before_source-array['status','reason','reviewed_at','metadata'];
 assert (select metadata-'review_resolution' from public.tag_suggestions where entity_id=fixture_id('unmapped:whitespace'))=before_source->'metadata';
 assert (select status='pending' from public.tag_suggestions where id=fixture_id('unmapped-source:bad-label')),'Different label accepted';
 assert not exists(select 1 from public.unified_tag_assignments where entity_id=fixture_id('unmapped:whitespace'));
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'superseded_proposals'='0';
 raise notice 'Whitespace-normalized import retirement preserves exact source metadata, record and assignments; different labels remain protected';
end$$;

-- A mapped label can be retired without granting automatic assignment rights.
truncate api_private.unmapped_import_tag_checks;
insert into public.unified_tags(id,name,slug,status)
 values(fixture_id('friendly-tag'),'Queer friendly','queer-friendly','active');
insert into public.venues(id,name) select fixture_id('friendly:'||n),'Fixture '||n
 from unnest(array['normal','reopen','record-source','retained-assignment','protected','held','stale','proposal-source']) n;
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('friendly-source:'||n),'venue',fixture_id('friendly:'||n),fixture_id('friendly-tag'),
 'queer-friendly','entity-tag-rules-v1','pending','Source evidence requires review',
 jsonb_build_object('origin','imported-tag','raw_label','queer-friendly')
 from unnest(array['normal','reopen','record-source','retained-assignment','protected','held','stale','proposal-source']) n;
insert into public.admin_review_cases(id,case_key,family,item,members)
 select fixture_id('friendly-case:'||n),'tags:'||fixture_id('friendly-source:'||n),'record',
  jsonb_build_object('queue_type','tags','id',fixture_id('friendly-source:'||n),'risk',
   case when n='protected' then 'safety' else 'integrity' end),
  jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('friendly-source:'||n)))
 from unnest(array['normal','reopen','record-source','retained-assignment','protected','held','stale','proposal-source']) n;
insert into public.admin_review_automation_jobs(case_id,status,fingerprint,review_block_reason)
 select fixture_id('friendly-case:'||n),'blocked',case when n='stale' then 'old' else 'initial' end,'missing_source_url'
 from unnest(array['normal','reopen','record-source','retained-assignment','protected','held','stale','proposal-source']) n;
update public.tag_suggestions set metadata=metadata||'{"manual_hold":true}' where id=fixture_id('friendly-source:held');
update public.tag_suggestions set metadata=metadata||'{"source_url":"https://example.org/venue"}'
 where id=fixture_id('friendly-source:proposal-source');
update public.venues set website='https://example.org/venue' where id=fixture_id('friendly:record-source');
insert into public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,evidence)
 values(fixture_id('friendly-tag'),fixture_id('friendly:retained-assignment'),'venues','manual','{"provenance":"existing"}');
alter table public.events add column if not exists data_source text,add column if not exists external_id text,
 add column if not exists event_type text,add column if not exists start_date timestamptz,
 add column if not exists end_date timestamptz,add column if not exists ticket_url text;
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.tour_departures(id uuid primary key,event_id uuid unique,source_key text unique,source_url text,
 tour_type text,published boolean,checked_at timestamptz,starts_on date,ends_on date);
\ir ../../migrations/99991797492758_review_unsupported_import_hints.sql
do $unsupported$
declare result jsonb;snapshot jsonb;
begin
 select jsonb_agg(to_jsonb(a) order by a.id) into snapshot from public.unified_tag_assignments a where tag_id=fixture_id('friendly-tag');
 result:=api_private.reconcile_unmapped_import_tags(100,true);
 assert result->>'superseded_proposals'='3' and result->>'cases_closed'='0',result::text;
 assert (select count(*)=8 from public.tag_suggestions where tag_id=fixture_id('friendly-tag') and status='pending');
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'superseded_proposals'='3' and result->>'cases_closed'='3',result::text;
 assert snapshot=(select jsonb_agg(to_jsonb(a) order by a.id) from public.unified_tag_assignments a where tag_id=fixture_id('friendly-tag'));
 assert (select count(*)=3 from public.tag_suggestions where tag_id=fixture_id('friendly-tag') and reviewed_by is null
  and status='superseded' and metadata#>>'{review_resolution,policy}'='unsupported_friendly_hint:v1');
 assert not exists(select 1 from public.entity_tag_rules where tag_id=fixture_id('friendly-tag'));
 perform api_private.queue_entity_tag('venue',fixture_id('friendly:normal'),fixture_id('friendly-tag'),'queer-friendly',
  '{"origin":"imported-tag","raw_label":"queer-friendly"}');
 assert (select status='superseded' from public.tag_suggestions where id=fixture_id('friendly-source:normal'));
 perform api_private.queue_entity_tag('venue',fixture_id('friendly:normal'),fixture_id('friendly-tag'),'queer-friendly',
  '{"origin":"imported-tag","raw_label":"queer-friendly","source_url":"https://example.org/new-evidence"}');
 assert (select status='pending' and reviewed_at is null from public.tag_suggestions where id=fixture_id('friendly-source:normal'));
 assert api_private.tag_proposal_lifecycle_context(fixture_id('friendly-source:normal'))
  #>>'{tag_target_lifecycle,policy}'='unsupported_friendly_hint:v1';
 update public.venues set website='https://example.org/new-publisher' where id=fixture_id('friendly:reopen');
 update api_private.unmapped_import_tag_checks set next_check_at=now() where suggestion_id=fixture_id('friendly-source:reopen');
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'reopened_proposals'='1' and result->>'superseded_proposals'='0',result::text;
 assert (select status='pending' and reviewed_at is null and tag_id=fixture_id('friendly-tag')
  from public.tag_suggestions where id=fixture_id('friendly-source:reopen'));
 assert not has_function_privilege('authenticated','api_private.friendly_hint_has_source(text,uuid,jsonb)','execute');
 raise notice 'Unsupported mapped hints retire with assignments preserved, protected and sourced cases intact, and both evidence paths reopening';
end $unsupported$;

truncate api_private.unmapped_import_tag_checks;
insert into public.unified_tags(id,name,slug,status,publication_role)
 values(fixture_id('tour-hint-tag'),'Tour','tour','active','utility');
insert into public.events(id,title,website,event_type,data_source,external_id,start_date,end_date,field_provenance)
 select fixture_id('tour-hint:'||n),'Fixture trip','https://example.org/trip','tour','trips-tours',n,
 '2027-01-01T00:00Z','2027-01-03T00:00Z',
 '{"tour_import":{"source_url":"https://example.org/trip","date_precision":"day","checked_at":"2026-12-17T00:00Z"}}'
 from unnest(array['match','dates-differ','source-differs','human-revision','held','unpublished','stale']) n;
insert into public.tour_departures
 select fixture_id('tour-hint-source:'||n),fixture_id('tour-hint:'||n),n,
 case when n='source-differs' then 'https://other.example.org/trip' else 'https://example.org/trip' end,
 'group_trip',n<>'unpublished','2026-12-17T00:00Z',
 case when n='dates-differ' then date '2027-01-02' else date '2027-01-01' end,date '2027-01-03'
 from unnest(array['match','dates-differ','source-differs','human-revision','held','unpublished','stale']) n;
insert into public.content_revisions values('events',fixture_id('tour-hint:human-revision'),'human',array['event_type']);
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('tour-hint-proposal:'||n),'event',fixture_id('tour-hint:'||n),fixture_id('tour-hint-tag'),
 'tour','entity-tag-rules-v1','pending','Source evidence requires review',
 '{"origin":"imported-tag","raw_label":"tour"}'
 from unnest(array['match','dates-differ','source-differs','human-revision','held','unpublished','stale']) n;
insert into public.admin_review_cases(id,case_key,family,item,members)
 select fixture_id('tour-hint-case:'||n),'tags:'||fixture_id('tour-hint-proposal:'||n),'record',
  jsonb_build_object('queue_type','tags','id',fixture_id('tour-hint-proposal:'||n),'risk','integrity',
   'meta',case when n='held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end),
  jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('tour-hint-proposal:'||n)))
 from unnest(array['match','dates-differ','source-differs','human-revision','held','unpublished','stale']) n;
insert into public.admin_review_automation_jobs(case_id,status,fingerprint,review_block_reason)
 select fixture_id('tour-hint-case:'||n),'blocked',case when n='stale' then 'old' else 'initial' end,'insufficient_confidence'
 from unnest(array['match','dates-differ','source-differs','human-revision','held','unpublished','stale']) n;
do $tour_hint$
declare result jsonb;event_before jsonb;
begin
 select to_jsonb(e) into event_before from public.events e where e.id=fixture_id('tour-hint:match');
 result:=api_private.reconcile_unmapped_import_tags(100,true);
 assert result->>'superseded_proposals'='1' and result->>'cases_closed'='0',result::text;
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'superseded_proposals'='1' and result->>'cases_closed'='1',result::text;
 assert (select status='superseded' and metadata#>>'{review_resolution,policy}'='redundant_tour_import_hint:v1'
   and metadata#>>'{review_resolution,tour_source,source_url}'='https://example.org/trip' and reviewed_by is null
  from public.tag_suggestions where id=fixture_id('tour-hint-proposal:match'));
 assert (select to_jsonb(e)=event_before from public.events e where e.id=fixture_id('tour-hint:match'));
 assert (select count(*)=6 from public.tag_suggestions where tag_id=fixture_id('tour-hint-tag') and status='pending');
 assert not exists(select 1 from public.unified_tag_assignments where tag_id=fixture_id('tour-hint-tag'));
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'superseded_proposals'='0';
 raise notice 'Redundant Tour proposals retire only with an exact published operator match and no human hold';
end $tour_hint$;
-- Operational causes stay behind the existing admin status boundary.
create table public.admin_automation_runs(id bigint primary key,automation_slug text,status text,started_at timestamptz,summary jsonb);
alter table public.admin_automations add column consecutive_failures integer default 0;
revoke all on function public.get_jev_review_status(uuid) from public,anon,service_role;
grant execute on function public.get_jev_review_status(uuid) to authenticated;
create temp table pause_contract_before as select proowner,proacl,proconfig,prosecdef
 from pg_proc where oid='public.get_jev_review_status(uuid)'::regprocedure;
\ir ../../migrations/99991797421189_review_provider_pause_status.sql
insert into public.admin_automation_runs values
 (1,'review_jev','error',now()-interval '10 minutes','{"reason":"Jev HTTP 402","response_body":"SECRET_SENTINEL"}'),
 (2,'review_jev','error',now()-interval '5 minutes','{"reason":"Jev HTTP 402"}'),
 (3,'review_jev','error',now(),'{"reason":"consecutive_failures >= 3","auto_paused":true}');
do $$declare result jsonb;begin
 update public.admin_automations set enabled=false,lifecycle_state='auto_paused',consecutive_failures=3 where slug='review_jev';
 begin perform public.get_jev_review_status();raise exception 'Nonadmin accepted';
 exception when insufficient_privilege then null;end;
 begin perform public.get_jev_review_health();raise exception 'Nonadmin health accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('test.admin','true',true);
 result:=public.get_jev_review_status();
 assert result#>>'{pause_reason,code}'='provider_payment_required' and result->>'enabled'='false';
 assert result::text not like '%SECRET_SENTINEL%';
 assert result->'counts' is not null and result->'jobs'='[]'::jsonb;
 assert public.get_jev_review_health()=jsonb_build_object('enabled',false,'pause_reason',result->'pause_reason','jobs','[]'::jsonb),
  'Lightweight health changed status or returned detailed jobs';
 update public.admin_automations set enabled=true where slug='review_jev';
 assert public.get_jev_review_status()->'pause_reason'='null'::jsonb,'Recovered automation kept stale failure';
 update public.admin_automations set enabled=false,lifecycle_state='paused' where slug='review_jev';
 assert public.get_jev_review_status()#>>'{pause_reason,code}'='manual_pause','Manual pause misidentified';
 update public.admin_automations set lifecycle_state='auto_paused',consecutive_failures=0 where slug='review_jev';
 assert public.get_jev_review_status()#>>'{pause_reason,code}'='manual_pause','Cleared failure counter kept stale automatic cause';
 update public.admin_automations set consecutive_failures=3 where slug='review_jev';
 update public.admin_automations set lifecycle_state='auto_paused' where slug='review_jev';
 insert into public.admin_automation_runs values(4,'review_jev','error',now()+interval '1 minute','{"reason":"Jev HTTP 503"}');
 assert public.get_jev_review_status()#>>'{pause_reason,code}'='automatic_failure','Old 402 overrode newer failure';
 delete from public.admin_automation_runs;
 assert public.get_jev_review_status()#>>'{pause_reason,code}'='automatic_failure','Missing history invented billing error';
 assert (select row(p.proowner,p.proacl,p.proconfig,p.prosecdef)=row(b.proowner,b.proacl,b.proconfig,b.prosecdef)
  from pg_proc p cross join pause_contract_before b where p.oid='public.get_jev_review_status(uuid)'::regprocedure);
 assert not has_function_privilege('authenticated','api_private.jev_review_pause_reason()','execute');
 assert not has_function_privilege('service_role','api_private.jev_review_pause_reason()','execute');
 assert not has_function_privilege('anon','public.get_jev_review_health(uuid)','execute');
 assert not has_function_privilege('service_role','public.get_jev_review_health(uuid)','execute');
 assert has_function_privilege('authenticated','public.get_jev_review_health(uuid)','execute');
 insert into public.admin_review_cases(id,family,item,members,fingerprint)
  values(fixture_id('health-case'),'record','{}','[]','current');
 insert into public.admin_review_automation_jobs(case_id,fingerprint,status)
  values(fixture_id('health-case'),'current','blocked');
 assert jsonb_array_length(public.get_jev_review_health(fixture_id('health-case'))->'jobs')=1;
 update public.admin_review_cases set fingerprint='changed' where id=fixture_id('health-case');
 assert public.get_jev_review_health(fixture_id('health-case'))->'jobs'='[]'::jsonb,'Stale case job surfaced';
 update public.admin_review_cases set active=false where id=fixture_id('health-case');
 update public.admin_review_automation_jobs set status='applied' where case_id=fixture_id('health-case');
 assert jsonb_array_length(public.get_jev_review_health(fixture_id('health-case'))->'jobs')=1,'Applied history disappeared';
 raise notice 'Review pause: native admin status preserves owner/ACL/config, billing versus app budget/manual/recovered/newer failures, bounded history and no provider-body disclosure';
end$$;

alter table public.venues add column closure_status text;
update public.venues set enrichment_status=coalesce(enrichment_status,'{}')||'{"manual_hold":true}'::jsonb
 where review_status='archived';
alter table public.venues drop column field_provenance;
\ir ../../migrations/99991797513086_review_redundant_merged_venue_tags.sql
insert into public.venues(id,name,city_id,country_id)
 select fixture_id('merged-tag-proof:'||n),n,fixture_id('venue-tag-city'),fixture_id('venue-tag-country')
 from unnest(array['survivor','unassigned-survivor','unified','venue','held','mixed','wrong-city','missing','stale','queued']) n;
update public.venues set duplicate_of_id=fixture_id('merged-tag-proof:survivor')
 where id in (select fixture_id('merged-tag-proof:'||n) from unnest(array['unified','venue','held','mixed','wrong-city','stale','queued']) n);
update public.venues set duplicate_of_id=fixture_id('merged-tag-proof:unassigned-survivor') where id=fixture_id('merged-tag-proof:missing');
update public.venues set city_id=fixture_id('different-city') where id=fixture_id('merged-tag-proof:wrong-city');
insert into public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source)
 values(public.resolve_entity_tag('karaoke'),fixture_id('merged-tag-proof:survivor'),'venues','manual');
insert into public.venue_tag_assignments(venue_id,tag_id)
 values(fixture_id('merged-tag-proof:survivor'),public.resolve_entity_tag('sauna'));
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('merged-tag-proposal:'||n),'venue',fixture_id('merged-tag-proof:'||n),
  public.resolve_entity_tag(label),label,'entity-tag-rules-v1','pending','Source evidence requires review','{"origin":"imported-tag"}'
 from unnest(array['unified','venue','held','mixed','wrong-city','missing','stale','queued']) n
 cross join lateral (select case when n='venue' then 'sauna' else 'karaoke' end label) tags;
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('merged-tag-case:'||n),'record',item,
  case when n='mixed' then jsonb_build_array(item,'{"queue_type":"event-quality"}'::jsonb) else jsonb_build_array(item) end
 from unnest(array['unified','venue','held','mixed','wrong-city','missing','stale','queued']) n
 cross join lateral (select jsonb_build_object('id',fixture_id('merged-tag-proposal:'||n),'queue_type','tags','risk','integrity',
  'meta',case when n='held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end) item) candidate;
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,review_block_reason)
 select fixture_id('merged-tag-case:'||n),case when n='stale' then 'prior' else 'initial' end,
  case when n='queued' then 'queued' else 'blocked' end,'protected_review'
 from unnest(array['unified','venue','held','mixed','wrong-city','missing','stale','queued']) n;
create temp table merged_venue_assignments_before as select * from public.venue_tag_assignments;
create temp table merged_unified_assignments_before as select * from public.unified_tag_assignments;
do $merged_proposals$
declare karaoke uuid:=public.resolve_entity_tag('karaoke'); result jsonb;
begin
 result:=api_private.reconcile_archived_tag_proposals(100,true);
 assert result->>'superseded_proposals'='2',result::text;
 assert not exists(select 1 from public.admin_review_repairs where reason='redundant_merged_venue_tag:v1');
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'cases_closed'='2';
 assert (select count(*)=2 from public.admin_review_repairs where reason='redundant_merged_venue_tag:v1'
  and next_value#>>'{metadata,review_resolution,surviving_venue_id}'=fixture_id('merged-tag-proof:survivor')::text);
 assert not exists(select 1 from public.admin_review_cases where id in(fixture_id('merged-tag-case:unified'),fixture_id('merged-tag-case:venue')) and active);
 assert (select count(*)=6 from public.tag_suggestions where id in (select fixture_id('merged-tag-proposal:'||n)
  from unnest(array['held','mixed','wrong-city','missing','stale','queued']) n) and status='pending');
 assert not exists(select 1 from merged_venue_assignments_before b full join public.venue_tag_assignments a using(id)
  where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from merged_unified_assignments_before b full join public.unified_tag_assignments a using(id)
  where to_jsonb(b) is distinct from to_jsonb(a));
 assert api_private.reconcile_archived_tag_proposals(100,false)->>'superseded_proposals'='0';
 perform api_private.queue_entity_tag('venue',fixture_id('merged-tag-proof:unified'),karaoke,'karaoke','{"origin":"imported-tag","fingerprint":"same-source"}');
 assert (select status='superseded' from public.tag_suggestions where id=fixture_id('merged-tag-proposal:unified'));
 update public.venues set duplicate_of_id=null where id=fixture_id('merged-tag-proof:unified');
 perform api_private.queue_entity_tag('venue',fixture_id('merged-tag-proof:unified'),karaoke,'karaoke','{"origin":"imported-tag","fingerprint":"same-source"}');
 assert (select status='pending' from public.tag_suggestions where id=fixture_id('merged-tag-proposal:unified'));
 assert api_private.tag_proposal_lifecycle_context(fixture_id('merged-tag-proposal:unified')) is not null;
 assert not has_function_privilege('service_role','api_private.redundant_merged_venue_tag(uuid,uuid,boolean)','execute');
 raise notice 'Merged venue proposals: exact existing assignment, holds, mixed and stale cases, unchanged assignments, producer replay and reopening passed';
end $merged_proposals$;

insert into public.venues(id,name)
 select fixture_id('late-friendly-venue:'||n),n from unnest(array['historical','transition','safety','stale','held','sourced']) n;
insert into public.tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('late-friendly-source:'||n),'venue',fixture_id('late-friendly-venue:'||n),fixture_id('friendly-tag'),
  'queer-friendly','entity-tag-rules-v1','pending','Source evidence requires review',
  '{"origin":"imported-tag","raw_label":"queer-friendly"}'::jsonb||case when n='held' then '{"manual_hold":true}'::jsonb
   when n='sourced' then '{"source_url":"https://example.org/official"}'::jsonb else '{}'::jsonb end
 from unnest(array['historical','transition','safety','stale','held','sourced']) n;
insert into public.admin_review_cases(id,case_key,family,item,members)
 select fixture_id('late-friendly-case:'||n),'tags:'||fixture_id('late-friendly-source:'||n),'record',item,jsonb_build_array(item)
 from unnest(array['historical','transition','safety','stale','held','sourced']) n
 cross join lateral (select jsonb_build_object('id',fixture_id('late-friendly-source:'||n),'queue_type','tags',
  'risk',case when n='safety' then 'safety' else 'integrity' end) item) src;
insert into public.admin_review_automation_jobs(case_id,status,fingerprint,review_block_reason,updated_at)
 select fixture_id('late-friendly-case:'||n),case when n='transition' then 'queued' else 'blocked' end,
  case when n='stale' then 'old' else 'initial' end, case when n='transition' then null else 'missing_source_url' end,now()
 from unnest(array['historical','transition','safety','stale','held','sourced']) n;
delete from api_private.unmapped_import_tag_checks where suggestion_id in
 (select fixture_id('late-friendly-source:'||n) from unnest(array['historical','transition','safety','stale','held','sourced']) n);
\ir ../../migrations/99991797528289_review_recheck_blocked_imported_tags.sql
do $late_verdict$
declare result jsonb;
begin
 assert exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('late-friendly-source:historical'));
 assert not exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id in
  (fixture_id('late-friendly-source:transition'),fixture_id('late-friendly-source:stale'),fixture_id('late-friendly-source:safety')));
 update public.admin_review_automation_jobs set status='blocked',review_block_reason='missing_source_url'
  where case_id=fixture_id('late-friendly-case:transition');
 assert exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('late-friendly-source:transition'));
 update api_private.unmapped_import_tag_checks set next_check_at=now()+interval '1 hour'
  where suggestion_id=fixture_id('late-friendly-source:transition');
 update public.admin_review_automation_jobs set status='blocked' where case_id=fixture_id('late-friendly-case:transition');
 assert (select next_check_at>now() from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('late-friendly-source:transition'));
 update api_private.unmapped_import_tag_checks set next_check_at=now() where suggestion_id=fixture_id('late-friendly-source:transition');
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert (select count(*)=2 from public.tag_suggestions where id in (fixture_id('late-friendly-source:transition'),fixture_id('late-friendly-source:historical')) and status='superseded'),result::text;
 assert (select count(*)=4 from public.tag_suggestions where id in (select fixture_id('late-friendly-source:'||n)
  from unnest(array['safety','stale','held','sourced']) n) and status='pending');
 assert not has_function_privilege('service_role','api_private.queue_blocked_friendly_tags(uuid)','execute');
 raise notice 'Late tag verdicts: backfill and future handoff, stale and safety refusals, unchanged verdict idempotence, protected holds and source evidence';
end $late_verdict$;

truncate api_private.unmapped_import_tag_checks;
update public.tag_suggestions set status='pending',reviewed_at=null,reason='Source evidence requires review',
 metadata='{"origin":"imported-tag","raw_label":"tour"}' where id=fixture_id('tour-hint-proposal:match');
update public.admin_review_cases set active=true where id=fixture_id('tour-hint-case:match');
update public.admin_review_automation_jobs set status='queued',review_block_reason=null where case_id=fixture_id('tour-hint-case:match');
delete from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('tour-hint-proposal:match');
\ir ../../migrations/99991797550003_review_redundant_tour_verdicts.sql
do $late_tour$
begin
 assert not exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('tour-hint-proposal:match'));
 assert not exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('tour-hint-proposal:stale'));
 update public.admin_review_automation_jobs set status='blocked',review_block_reason='insufficient_confidence',updated_at=now()
  where case_id=fixture_id('tour-hint-case:match');
 assert exists(select 1 from api_private.unmapped_import_tag_checks where suggestion_id=fixture_id('tour-hint-proposal:match'));
 assert api_private.reconcile_unmapped_import_tags(100,false)->>'cases_closed'='1';
 assert (select status='superseded' from public.tag_suggestions where id=fixture_id('tour-hint-proposal:match'));
 assert not has_function_privilege('service_role','api_private.queue_blocked_redundant_tour_tags(uuid)','execute');
end $late_tour$;

truncate api_private.unmapped_import_tag_checks;
alter table public.venues add column if not exists safety_gated boolean default false,
 add column if not exists seo_deindex_reason text,add column if not exists closure_status text default 'open';
alter table public.events add column if not exists safety_gated boolean default false;
insert into public.venues(id,name,seo_indexable,seo_deindex_reason,safety_gated,closure_status)
 select fixture_id('inactive-tag-target:'||n),n,false,'thin',n='safety','open' from unnest(array['thin','safety','held']) n;
insert into public.events(id,title,status,start_date,end_date,is_public)
 values(fixture_id('inactive-tag-target:completed'),'Completed fixture','completed',now()-interval '3 days',now()-interval '2 days',true);
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,reason,metadata)
 select fixture_id('inactive-tag-source:'||n),case when n='completed' then 'event' else 'venue' end,
  fixture_id('inactive-tag-target:'||n),'unmappable-inactive-fixture','entity-tag-rules-v1','pending','Source evidence requires review',
  '{"origin":"imported-tag","raw_label":"unmappable-inactive-fixture"}'::jsonb||case when n='held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end
 from unnest(array['thin','completed','safety','held']) n;
insert into public.admin_review_cases(id,case_key,family,item,members)
 select fixture_id('inactive-tag-case:'||n),'tags:'||fixture_id('inactive-tag-source:'||n),'record',item,jsonb_build_array(item)
 from unnest(array['thin','completed','safety','held']) n
 cross join lateral (select jsonb_build_object('id',fixture_id('inactive-tag-source:'||n),'queue_type','tags','risk','integrity') item) src;
insert into public.admin_review_automation_jobs(case_id,status,fingerprint,review_block_reason,updated_at)
 select fixture_id('inactive-tag-case:'||n),'blocked','initial','protected_review',now() from unnest(array['thin','completed','safety','held']) n;
delete from api_private.unmapped_import_tag_checks where suggestion_id in
 (select fixture_id('inactive-tag-source:'||n) from unnest(array['thin','completed','safety','held']) n);
\ir ../../migrations/99991797550005_review_unmappable_inactive_import_hints.sql
do $inactive_hints$
declare result jsonb;
begin
 result:=api_private.reconcile_unmapped_import_tags(100,false);
 assert result->>'cases_closed'='2',result::text;
 assert (select count(*)=2 from public.tag_suggestions where id in(fixture_id('inactive-tag-source:thin'),fixture_id('inactive-tag-source:completed'))
  and status='superseded' and tag_id is null and reviewed_by is null);
 assert (select count(*)=2 from public.tag_suggestions where id in(fixture_id('inactive-tag-source:safety'),fixture_id('inactive-tag-source:held')) and status='pending');
 assert not exists(select 1 from public.unified_tag_assignments where entity_id in(fixture_id('inactive-tag-target:thin'),fixture_id('inactive-tag-target:completed')));
 assert (select not seo_indexable and review_status='approved' from public.venues where id=fixture_id('inactive-tag-target:thin'));
 assert (select status='completed' from public.events where id=fixture_id('inactive-tag-target:completed'));
 raise notice 'Inactive target hints retire without assigning tags, changing publication, or resolving safety and manual holds';
end $inactive_hints$;

-- The imported-label eligibility arm was added after the fixture's base writer.
create function api_private.tag_proposal_group(public.tag_suggestions) returns text
language sql stable as $$select null::text$$;
do $fixture$
begin
 execute replace(pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure),
   'and exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)',
   'and (exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id) or
     (s.metadata->>''origin''=''imported-tag'' and api_private.tag_proposal_group(s) is null))');
end $fixture$;
alter table public.admin_automations add column conditions jsonb;
\ir ../../migrations/99991797769960_literal_tag_review_automation.sql

insert into public.events(id,title,description,status,is_public)
values
 (fixture_id('literal:title'),'Friday Karaoke',null,'active',true),
 (fixture_id('literal:body'),'Sunday afternoon','Join us for karaoke on Sunday.','completed',true),
 (fixture_id('literal:negative'),'Karaoke at the bar','Karaoke is not allowed.','active',true),
 (fixture_id('literal:other'),'Sunday afternoon','Karaoke is available at the next door bar.','active',true),
 (fixture_id('literal:hold'),'Friday Karaoke',null,'active',true),
 (fixture_id('literal:private'),'Friday Karaoke',null,'completed',false),
 (fixture_id('literal:removed'),'Friday Karaoke',null,'active',true);

insert into public.tag_suggestions(id,entity_id,entity_type,tag_id,suggested_tag_name,source,status,reason,metadata)
select fixture_id('literal-source:'||n),fixture_id('literal:'||n),'event',t.id,'karaoke',
 'entity-tag-rules-v1','pending','Source evidence requires review',
 jsonb_build_object('origin','catalogue-source-copy') ||
 case when n='hold' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end
from unnest(array['title','body','negative','other','hold','private','removed']) n
cross join public.unified_tags t where t.slug='karaoke'
on conflict (entity_id,entity_type,suggested_tag_name) do update
set id=excluded.id,metadata=excluded.metadata;

insert into public.tag_suggestions(entity_id,entity_type,tag_id,suggested_tag_name,source,status,reviewed_at)
select fixture_id('literal:removed'),'event',id,'editor removal','entity-tag-rules-v1','rejected',now()
from public.unified_tags where slug='karaoke';
insert into public.admin_review_cases(id,case_key,family,item,members)
select fixture_id('literal-case:'||n),'tags:'||fixture_id('literal-source:'||n),'record',item,jsonb_build_array(item)
from unnest(array['title','body','negative']) n
cross join lateral (select jsonb_build_object('id',fixture_id('literal-source:'||n),'queue_type','tags') item) src;

do $literal_tests$
declare result jsonb;
begin
 assert api_private.literal_tag_excerpt('event','rubber','Rubber stamp carving',null) is null;
 assert api_private.literal_tag_excerpt('event','leather','Leatherworking 101',null) is null;
 assert api_private.literal_tag_excerpt('event','drag','Evening programme','Drag brunch starts at noon.')='Drag brunch starts at noon.';
 assert api_private.literal_tag_excerpt('event','karaoke','Evening programme','See https://example.org/karaoke.') is null;
 assert api_private.literal_tag_excerpt('venue','karaoke','The pub','Karaoke party this Saturday.') is null;
 assert api_private.literal_tag_excerpt('venue','karaoke','The pub','We host weekly karaoke.')='We host weekly karaoke.';
 result:=api_private.resolve_literal_tag_reviews(100,true);
 assert result->>'matched'='2' and result->>'approved'='0',result::text;
 assert (select count(*)=7 from public.tag_suggestions where entity_id in (select id from public.events where id=any(
   array(select fixture_id('literal:'||n) from unnest(array['title','body','negative','other','hold','private','removed']) n))) and status='pending');
 result:=api_private.resolve_literal_tag_reviews(100,false);
 assert result->>'approved'='2' and result->'failures'='[]'::jsonb,result::text;
 assert (select count(*)=2 from public.admin_review_repairs where reason='literal_tag_review:v1');
 assert (select count(*)=2 from public.unified_tag_assignments where entity_id in
   (fixture_id('literal:title'),fixture_id('literal:body')) and evidence ? 'excerpt');
 assert (select tags=array['karaoke'] and status='completed' from public.events where id=fixture_id('literal:body'));
 assert (select count(*)=2 from public.admin_review_cases where id in
   (fixture_id('literal-case:title'),fixture_id('literal-case:body')) and not active);
 assert (select active from public.admin_review_cases where id=fixture_id('literal-case:negative'));
 result:=api_private.resolve_literal_tag_reviews(100,false);
 assert result->>'matched'='0',result::text;
 assert not has_function_privilege('authenticated','api_private.resolve_literal_tag_reviews(integer,boolean)','execute');
end $literal_tests$;


\ir ../../migrations/99991797769961_literal_tag_programme_titles.sql
do $programme_titles$
begin
 assert api_private.literal_tag_excerpt('event','leather','Mr. Wisconsin Leather 2027',null) is not null;
 assert api_private.literal_tag_excerpt('event','leather','Leather @ Fetish Pride',null) is not null;
 assert api_private.literal_tag_excerpt('event','latex','Latex Ball 2027',null) is not null;
 assert api_private.literal_tag_excerpt('event','rubber','Rubber Fest',null) is not null;
 assert api_private.literal_tag_excerpt('event','rubber','Art workshop','Rubber stamp carving.') is null;
 assert api_private.literal_tag_excerpt('event','rubber','Club night','Dress code: leather, rubber, latex.') is not null;
 assert api_private.literal_tag_excerpt('event','sneakers','Yoga','Dress code: casual. Sneakers allowed.') is null;
 assert api_private.literal_tag_excerpt('event','sneakers','Silver Sneakers Yoga',null) is null;
 assert api_private.literal_tag_excerpt('event','latex','Latex Ball','Latex is not allowed.') is null;
end $programme_titles$;


\ir ../../migrations/99991797769962_review_tag_direct_evidence.sql
do $direct_evidence$
begin
 assert api_private.literal_tag_excerpt('event','social','Cigar Social',null) is not null;
 assert api_private.literal_tag_excerpt('event','drag','Dragalicious Brunch',null) is not null;
 assert api_private.literal_tag_excerpt('event','drag','Pride After Party',
   'The official after-party takes place at the venue, with DJs and drag performances.') is not null;
 assert api_private.literal_tag_excerpt('event','film','Pride After Party',
   'This is the official after-party for the film screening.') is null;
 assert api_private.literal_tag_excerpt('event','drag','Music night',
   'This is the official after-party for the drag showcase.') is null;
 assert api_private.literal_tag_excerpt('event','rubber','Rubber Party!',
   'Learn to dress without damaging your rubber.') is not null;
 assert api_private.literal_tag_excerpt('event','rubber','Rubber Party!',
   'The dress code does not allow rubber.') is null;
 assert api_private.literal_tag_excerpt('event','rubber','Gear night',
   'A strict mandatory dress code applies: leather-rubber-jockstrap.') is not null;
 assert api_private.literal_tag_excerpt('event','sneakers','Yacht party',
   'Dress code: jeans and sneakers okay.') is null;
 assert api_private.literal_tag_excerpt('event','leather','Dance class',
   'Please wear leather-soled shoes.') is null;
 assert api_private.literal_tag_excerpt('venue','beach','Example Beach',
   'Example Beach is a public nude beach.') is not null;
 assert api_private.literal_tag_excerpt('event','sex-swing','Dance party','A comic slings jokes.') is null;
end $direct_evidence$;


\ir ../../migrations/99991797769963_ignore_care_instructions_in_tag_negation.sql
do $care_instructions$
begin
 assert exists (select 1 from public.entity_tag_candidates('event','Gear night',
   'Learn to dress without damaging your rubber gear.','https://example.com/event') where slug='rubber' and auto_apply);
 assert not exists (select 1 from public.entity_tag_candidates('event','Gear night',
   'There is no rubber gear.','https://example.com/event') where slug='rubber' and auto_apply);
end $care_instructions$;

rollback;
