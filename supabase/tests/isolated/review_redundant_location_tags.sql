\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('review_automatic_resolution',true);
create table public.countries(id uuid primary key,name text,duplicate_of_id uuid,shell_status text default 'real');
create table public.cities(id uuid primary key,name text,country_id uuid,duplicate_of_id uuid,shell_status text default 'real');
create table public.venues(id uuid primary key,name text,city_id uuid,country_id uuid,duplicate_of_id uuid,tags text[] default '{}');
create table public.events(id uuid primary key,title text,city_id uuid,country_id uuid,duplicate_of_id uuid,tags text[] default '{}');
create table public.organizations(id uuid primary key,name text,city_id uuid,country_id uuid,duplicate_of_id uuid,tags text[] default '{}');
create table public.unified_tags(id uuid primary key,slug text unique,name text,status text default 'active',merged_into_id uuid,
 publication_role text default 'entity_redirect',publication_role_reviewed_at timestamptz default now(),canonical_entity_type text,
 canonical_entity_id uuid,canonical_entity_reviewed_at timestamptz default now(),restoration_review_required boolean default false);
create table public.unified_tag_assignments(tag_id uuid,entity_id uuid,entity_type text);
create table public.tag_suggestions(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,tag_id uuid,
 suggested_tag_name text,source text,status text,confidence numeric,reason text,metadata jsonb,reviewed_by uuid,reviewed_at timestamptz,
 created_at timestamptz default now(),unique(entity_id,entity_type,suggested_tag_name));
create table public.review_queue(entity_type text,entity_id uuid,status text,resolved_by uuid,details jsonb);
create table public.admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,active boolean,updated_at timestamptz);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function public.admin_review_item(text,uuid) returns jsonb language sql as $$
 select to_jsonb(s) from public.tag_suggestions s where $1='tags' and s.id=$2 and s.status='pending'$$;
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'existing_resolution',0);end$$;
\ir :native_entity_tag_functions
revoke all on function api_private.queue_entity_tag(text,uuid,uuid,text,jsonb) from public,anon,authenticated;
create trigger entity_tag_review_changed after update of status on public.tag_suggestions
 for each row execute function api_private.entity_tag_review_changed();

insert into public.countries(id,name) values(fixture_id('country'),'Country'),(fixture_id('other-country'),'Other country');
insert into public.countries values(fixture_id('merged-country'),'Merged country',fixture_id('country'),'real'),
 (fixture_id('placeholder-country'),'Placeholder country',null,'placeholder');
insert into public.cities values(fixture_id('city'),'City',fixture_id('country'),null,'real'),
 (fixture_id('placeholder'),'Placeholder',fixture_id('country'),null,'placeholder'),
 (fixture_id('merged-city'),'Merged city',fixture_id('country'),fixture_id('city'),'real');
insert into public.unified_tags(id,slug,name,canonical_entity_type,canonical_entity_id)
select fixture_id('tag:'||n),'location-'||n,'Location '||n,'country',fixture_id('country') from generate_series(1,44)n;
insert into public.venues(id,name,city_id,country_id)
select fixture_id('entity:'||n),'Venue '||n,fixture_id('city'),fixture_id('country') from generate_series(1,44)n where n not in(3,4);
insert into public.organizations values(fixture_id('entity:3'),'Organizer',fixture_id('city'),fixture_id('country'),null,'{}');
insert into public.events values(fixture_id('entity:4'),'Event',fixture_id('city'),fixture_id('country'),null,'{}');
insert into public.unified_tag_assignments values(fixture_id('tag:5'),fixture_id('entity:5'),'venue');
-- Native producer reproduces the pre-fix redundant proposal.
select api_private.queue_entity_tag('venue',fixture_id('entity:1'),null,'location-1',
 '{"origin":"imported-tag","fingerprint":"same-source","raw_label":"location-1"}');
do $$begin assert exists(select 1 from public.tag_suggestions where suggested_tag_name='location-1' and status='pending');end$$;
delete from public.tag_suggestions;
insert into public.tag_suggestions(id,entity_type,entity_id,suggested_tag_name,source,status,confidence,reason,metadata)
select fixture_id('suggestion:'||n),case n when 3 then 'organization' when 4 then 'event' else 'venue' end,
 fixture_id('entity:'||n),'location-'||n,'entity-tag-rules-v1','pending',0.7,'Source evidence requires review',
 jsonb_build_object('origin','imported-tag','raw_label','location-'||n,'fingerprint','same-source') from generate_series(1,44)n;
insert into public.admin_review_cases
select fixture_id('case:'||n),'record',jsonb_build_object('queue_type','tags','id',fixture_id('suggestion:'||n)),
 jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('suggestion:'||n))),true,now() from generate_series(1,44)n;
update public.unified_tags set canonical_entity_type='city',canonical_entity_id=fixture_id('city') where slug='location-1';
update public.unified_tags set publication_role='facet' where slug='location-5';
update public.unified_tags set publication_role_reviewed_at=null where slug='location-6';
update public.unified_tags set canonical_entity_reviewed_at=null where slug='location-7';
update public.unified_tags set status='deprecated' where slug='location-8';
update public.unified_tags set merged_into_id=fixture_id('tag:2') where slug='location-9';
update public.unified_tags set restoration_review_required=true where slug='location-10';
update public.unified_tags set canonical_entity_id=null where slug='location-11';
update public.unified_tags set canonical_entity_type='venue' where slug='location-12';
update public.unified_tags set canonical_entity_id=fixture_id('missing-country') where slug='location-13';
update public.unified_tags set canonical_entity_type='city',canonical_entity_id=fixture_id('placeholder') where slug='location-14';
update public.venues set city_id=fixture_id('placeholder') where id=fixture_id('entity:14');
update public.unified_tags set canonical_entity_type='city',canonical_entity_id=fixture_id('merged-city') where slug='location-15';
update public.venues set city_id=fixture_id('merged-city') where id=fixture_id('entity:15');
update public.venues set duplicate_of_id=fixture_id('entity:1') where id=fixture_id('entity:16');
delete from public.venues where id=fixture_id('entity:17');
update public.venues set country_id=fixture_id('other-country') where id=fixture_id('entity:18');
update public.unified_tags set canonical_entity_type='city',canonical_entity_id=fixture_id('other-city') where slug='location-19';
update public.tag_suggestions set tag_id=fixture_id('tag:20') where id=fixture_id('suggestion:20');
update public.tag_suggestions set source='manual' where id=fixture_id('suggestion:21');
update public.tag_suggestions set metadata=metadata||'{"origin":"contradictory-source"}' where id=fixture_id('suggestion:22');
update public.tag_suggestions set reason='Keep for editorial review' where id=fixture_id('suggestion:23');
update public.tag_suggestions set reviewed_by=fixture_id('human') where id=fixture_id('suggestion:24');
update public.tag_suggestions set reviewed_at=now() where id=fixture_id('suggestion:25');
update public.tag_suggestions s set metadata=metadata||jsonb_build_object(h.key,true)
from unnest(array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
 with ordinality h(key,n) where s.id=fixture_id('suggestion:'||(25+h.n));
insert into public.review_queue values('tag_suggestion',fixture_id('suggestion:33'),'pending',null,'{"manual_hold":true}'),
 ('tag_suggestions',fixture_id('suggestion:34'),'pending',fixture_id('human'),'{}');
update public.tag_suggestions set status='approved' where id=fixture_id('suggestion:35');
update public.tag_suggestions set entity_type='tag' where id=fixture_id('suggestion:36');
update public.unified_tags set canonical_entity_type=null where slug='location-37';
update public.tag_suggestions set metadata='[]' where id=fixture_id('suggestion:38');
update public.tag_suggestions set metadata=metadata||'{"review_resolution":{"policy":"editorial"}}' where id=fixture_id('suggestion:39');
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('queue_type','general-review','id',fixture_id('other-finding')))
 where id=fixture_id('case:40');
update public.admin_review_cases set members=jsonb_build_array(jsonb_build_object('queue_type','tags','id',fixture_id('other-finding')))
 where id=fixture_id('case:41');
update public.unified_tags set restoration_review_required=null where slug='location-42';
update public.unified_tags set canonical_entity_id=fixture_id('merged-country') where slug='location-43';
update public.venues set country_id=fixture_id('merged-country') where id=fixture_id('entity:43');
update public.unified_tags set canonical_entity_id=fixture_id('placeholder-country') where slug='location-44';
update public.venues set country_id=fixture_id('placeholder-country') where id=fixture_id('entity:44');
\ir ../../migrations/99991797336852_review_redundant_location_tags.sql

-- Count costly helper calls without changing their results or locks.
create table public.fixture_location_checks(locked boolean);
do $instrument$
declare d text;anchor text:=E'\nbegin\n';
begin
 d:=pg_get_functiondef('api_private.redundant_location_tag(text,uuid,text,boolean)'::regprocedure);
 assert (length(d)-length(replace(d,anchor,'')))/length(anchor)=1;
 execute replace(d,anchor,anchor||'insert into public.fixture_location_checks values(p_lock);');
 perform api_private.reconcile_redundant_location_tags(1,true);
 assert exists(select 1 from public.fixture_location_checks where not locked), 'Pre-fix scan not reproduced';
end $instrument$;
\ir ../../migrations/99991797338667_review_location_tag_scan_bounds.sql

-- A failing native side effect must roll back source writes, case closures and audit.
create function public.fixture_bad_tag_trigger() returns trigger language plpgsql as $$begin
 if new.status='rejected' and new.id=public.fixture_id('suggestion:1') then
  update public.venues set name='Unexpected write' where id=public.fixture_id('entity:1');end if;return new;end$$;
create trigger fixture_bad_tag_trigger after update of status on public.tag_suggestions
 for each row execute function public.fixture_bad_tag_trigger();
do $$begin
 begin perform api_private.reconcile_redundant_location_tags(100,false);
  raise exception 'Expected immutable-fact guard';
 exception when raise_exception then
  if sqlerrm not like 'Location proposal cleanup changed existing facts %' then raise;end if;
 end;
 assert (select name='Venue 1' from public.venues where id=fixture_id('entity:1'));
 assert not exists(select 1 from public.admin_review_repairs);
 assert not exists(select 1 from public.tag_suggestions where status='rejected');
end$$;
drop trigger fixture_bad_tag_trigger on public.tag_suggestions;

do $test$
declare r jsonb;before_entities jsonb;before_tags jsonb;before_assignments jsonb;before_hold jsonb;before_excluded jsonb;
begin
 assert api_private.redundant_location_tag('tag',fixture_id('entity:1'),'location-1') is null;
 assert api_private.redundant_location_tag('venue',fixture_id('missing'),'location-1') is null;
 assert api_private.redundant_location_tag('venue',fixture_id('entity:1'),$q$location-1';select 1;$q$) is null;
 assert api_private.reconcile_redundant_location_tags(0,false)->>'redundant_proposals'='0';
 assert api_private.reconcile_redundant_location_tags(100,true)->>'redundant_proposals'='6';
 assert not exists(select 1 from public.admin_review_repairs);
 update public.admin_automations set enabled=false;
 assert api_private.reconcile_redundant_location_tags(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 select jsonb_build_array((select jsonb_agg(to_jsonb(v) order by id) from public.venues v),
  (select jsonb_agg(to_jsonb(e) order by id) from public.events e),(select jsonb_agg(to_jsonb(o) order by id) from public.organizations o),
  (select jsonb_agg(to_jsonb(c) order by id) from public.cities c),(select jsonb_agg(to_jsonb(c) order by id) from public.countries c)) into before_entities;
 select jsonb_agg(to_jsonb(t) order by id) into before_tags from public.unified_tags t;
 select jsonb_agg(to_jsonb(a)) into before_assignments from public.unified_tag_assignments a;
 select jsonb_agg(to_jsonb(s) order by id) into before_excluded from public.tag_suggestions s
  where id not in(select fixture_id('suggestion:'||n) from unnest(array[1,2,3,4,40,41])n);
 truncate public.fixture_location_checks;
 r:=api_private.run_review_automatic_resolution(100,false);
 assert r#>>'{redundant_location_tags,redundant_proposals}'='6' and r#>>'{redundant_location_tags,cases_closed}'='4',r::text;
 assert not exists(select 1 from public.fixture_location_checks where not locked), 'Candidate scan serialized unselected records';
 assert (select count(*) from public.fixture_location_checks)<=12, 'Full checks exceeded bounded apply batch';
 assert before_entities=jsonb_build_array((select jsonb_agg(to_jsonb(v) order by id) from public.venues v),
  (select jsonb_agg(to_jsonb(e) order by id) from public.events e),(select jsonb_agg(to_jsonb(o) order by id) from public.organizations o),
  (select jsonb_agg(to_jsonb(c) order by id) from public.cities c),(select jsonb_agg(to_jsonb(c) order by id) from public.countries c));
 assert before_tags=(select jsonb_agg(to_jsonb(t) order by id) from public.unified_tags t);
 assert before_assignments=(select jsonb_agg(to_jsonb(a)) from public.unified_tag_assignments a);
 assert (select count(*) from public.tag_suggestions where status='rejected')=6;
 assert (select bool_and(status='rejected') from public.tag_suggestions
  where id in(select fixture_id('suggestion:'||n) from unnest(array[1,2,3,4,40,41])n));
 assert before_excluded=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s
  where id not in(select fixture_id('suggestion:'||n) from unnest(array[1,2,3,4,40,41])n)), 'Excluded proposals changed';
 assert (select count(*) from public.admin_review_cases where not active)=4;
 assert (select bool_and(not active) from public.admin_review_cases
  where id in(select fixture_id('case:'||n) from generate_series(1,4)n));
 assert (select bool_and(active) from public.admin_review_cases where id in(fixture_id('case:40'),fixture_id('case:41')));
 assert (select count(*) from public.admin_review_repairs where reason='redundant_location_tag:v1')=6;
 assert (select bool_and(next_value#>>'{metadata,review_resolution,human_reviewed}'='false')
  from public.admin_review_repairs where reason='redundant_location_tag:v1');
 assert api_private.reconcile_redundant_location_tags(100,false)->>'redundant_proposals'='0';
 -- Same reviewed location stays suppressed on source replay, even with new evidence.
 perform api_private.queue_entity_tag('venue',fixture_id('entity:2'),null,'location-2','{"origin":"imported-tag","fingerprint":"new-source"}');
 assert (select status='rejected' from public.tag_suggestions where id=fixture_id('suggestion:2'));
 -- Changing location reopens the proposal without needing an unrelated source change.
 update public.venues set country_id=fixture_id('other-country') where id=fixture_id('entity:2');
 perform api_private.queue_entity_tag('venue',fixture_id('entity:2'),null,'location-2','{"origin":"imported-tag","fingerprint":"same-source"}');
 assert (select status='pending' and reviewed_at is null and not(metadata?'review_resolution') from public.tag_suggestions where id=fixture_id('suggestion:2'));
 -- Reclassifying the reviewed tag as assignable also reopens its exact proposal.
 update public.unified_tags set publication_role='facet' where slug='location-1';
 perform api_private.queue_entity_tag('venue',fixture_id('entity:1'),fixture_id('tag:1'),'location-1','{"origin":"imported-tag","fingerprint":"same-source"}');
 assert (select status='pending' and tag_id=fixture_id('tag:1') and reviewed_at is null
  from public.tag_suggestions where id=fixture_id('suggestion:1'));
 -- New matching entities never enter the queue; explicit holds still do.
 insert into public.events values(fixture_id('fresh'),'Fresh',fixture_id('city'),fixture_id('country'),null,'{}');
 perform api_private.queue_entity_tag('event',fixture_id('fresh'),null,'location-2','{"origin":"imported-tag"}');
 assert not exists(select 1 from public.tag_suggestions where entity_id=fixture_id('fresh'));
 perform api_private.queue_entity_tag('event',fixture_id('fresh'),null,'location-2','{"origin":"imported-tag","manual_hold":true}');
 assert exists(select 1 from public.tag_suggestions where entity_id=fixture_id('fresh') and status='pending');
 -- Neither a human choice nor a hold may be overwritten by a fresh writer.
 select jsonb_agg(to_jsonb(s) order by id) into before_hold from public.tag_suggestions s
  where id in(select fixture_id('suggestion:'||n) from unnest(array[21,23,24,25,26,39])n);
 perform api_private.queue_entity_tag('venue',fixture_id('entity:'||n),fixture_id('tag:'||n),'location-'||n,'{"origin":"imported-tag","fingerprint":"new"}')
  from unnest(array[21,23,24,25,26,39])n;
 assert before_hold=(select jsonb_agg(to_jsonb(s) order by id) from public.tag_suggestions s
  where id in(select fixture_id('suggestion:'||n) from unnest(array[21,23,24,25,26,39])n));
 -- A changed fingerprint can still reopen an ordinary automatic rejection.
 update public.tag_suggestions set status='rejected',reviewed_at=now() where id=fixture_id('suggestion:18');
 perform api_private.queue_entity_tag('venue',fixture_id('entity:18'),null,'location-18','{"origin":"imported-tag","fingerprint":"new-source"}');
 assert (select status='pending' and reviewed_at is null from public.tag_suggestions where id=fixture_id('suggestion:18'));
 assert api_private.reconcile_redundant_location_tags(100,false)->>'redundant_proposals'='0';
 assert not has_function_privilege('anon','api_private.redundant_location_tag(text,uuid,text,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_redundant_location_tags(integer,boolean)','execute');
 assert has_function_privilege('service_role','api_private.reconcile_redundant_location_tags(integer,boolean)','execute');
 perform set_config('test.actor',fixture_id('human')::text,true);
 begin perform api_private.reconcile_redundant_location_tags(1,false);raise exception 'Expected internal actor guard';
 exception when raise_exception then if sqlerrm<>'Internal actor required' then raise;end if;end;
 raise notice 'Redundant geography proposals: 6 eligible, 38 exclusions, grouped/inconsistent cases held, real native trigger, unchanged entities/tags/assignments, atomic rollback, producer suppression, location/ontology-change reopening, replay protection, pause, idempotence and ACLs passed';
end $test$;
rollback;
