\set ON_ERROR_STOP on
begin;
create role anon; create role authenticated; create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function assert_admin_or_internal() returns void language sql as $$select$$;
create function city_canonical_key(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create function fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function api_private.ingestion_run_is_live(uuid) returns boolean language sql as $$select $1 is not null$$;
create table admin_automations(slug text primary key,enabled boolean);
insert into admin_automations values('review_automatic_resolution',true);
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,country_id uuid,name text,duplicate_of_id uuid);
insert into countries values(fixture_id('country'),'CH');
insert into cities values(fixture_id('city'),fixture_id('country'),'Bern',null);
create table events(id uuid primary key,title text,start_date timestamptz,end_date timestamptz,venue_name text,parent_event_id uuid,
 city_id uuid,country_id uuid,duplicate_of_id uuid,programme_official boolean,review_status text,is_public boolean,safety_gated boolean,field_provenance jsonb);
create table ingestion_staging(id uuid primary key,source_name text,source_type text,source_entity_id text,entity_type text,target_table text,
 disposition text,review_status text,target_record_id uuid,reviewed_by uuid,reviewed_at timestamptz,review_notes text,
 dedup_status text,dedup_match_table text,dedup_match_id uuid,dedup_details jsonb,normalized_data jsonb,
 raw_data jsonb,enriched_data jsonb,pipeline_run_id uuid,created_at timestamptz,processed_at timestamptz,updated_at timestamptz);
create table content_revisions(source_table text,source_id uuid,actor_kind text);
create table api_private.ingestion_domain_queue(staging_id uuid,lease_expires_at timestamptz);
create table review_queue(id uuid primary key,entity_type text,entity_id uuid,resolved_by uuid,status text,details jsonb);
create table admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,active boolean,updated_at timestamptz);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function admin_review_item(text,uuid) returns jsonb language sql as $$select to_jsonb(s) from public.ingestion_staging s where id=$2 and disposition='pending' and review_status='pending_review'$$;
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'base',true);end$$;
\ir ../../migrations/99991797262100_review_festival_occurrence_duplicates.sql
\ir ../../migrations/99991797262101_review_festival_hold_lookups.sql

create function add_festival_fixture(n integer) returns void language plpgsql as $$
declare eid uuid:=fixture_id('event'||n);sid uuid:=fixture_id('stage'||n);
begin
 insert into events(id,title,start_date,end_date,venue_name,parent_event_id,city_id,country_id,duplicate_of_id,
  programme_official,review_status,is_public,safety_gated,field_provenance)
 values(eid,'Film '||n,'2026-11-10T19:30Z',null,'Kino REX',fixture_id('edition'),fixture_id('city'),fixture_id('country'),
  null,true,'approved',true,false,'{"official_source":{"url":"https://festival.example/de/film"}}');
 insert into ingestion_staging values(sid,'festival-programme','festival-programme','source'||n,'event','events','pending','pending_review',null,null,null,null,
  'duplicate','events',eid,'{}',jsonb_build_object('sourceName','festival-programme','entityType','event','sourceId','source'||n,
   'title','Film '||n,'venue_name','Kino REX','parent_event_id',fixture_id('edition'),'start_date','2026-11-10T19:30Z',
   'website','https://festival.example/fr/film','metadata',jsonb_build_object('edition_id',fixture_id('edition'),'source','festival-programme','url','https://festival.example/fr/film'),
   'location',jsonb_build_object('city','Bern','country','CH')),'{"raw":"preserve"}','{"enriched":"preserve"}',null,now(),null,now());
 insert into admin_review_cases values(fixture_id('case'||n),'record',jsonb_build_object('queue_type','staging','id',sid),
  jsonb_build_array(jsonb_build_object('queue_type','staging','id',sid)),true,now());
end$$;
select add_festival_fixture(n) from generate_series(1,20)n;
update ingestion_staging set reviewed_at='2026-12-11T10:16Z',review_notes='auto-autonomy:v1 approved: validation passed with warnings only' where id=fixture_id('stage2');
insert into admin_review_repairs select 'ingestion_staging',id,'autonomy_staging_approved',null,to_jsonb(s) from ingestion_staging s where id=fixture_id('stage2');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{title}','"Unrelated film"') where id=fixture_id('stage3');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{start_date}','"2026-11-11T19:30Z"') where id=fixture_id('stage4');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{venue_name}','"Different cinema"') where id=fixture_id('stage5');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{parent_event_id}',to_jsonb(fixture_id('different-edition')::text)) where id=fixture_id('stage6');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{end_date}','"2026-11-11T19:30Z"') where id=fixture_id('stage7');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,country}','"DE"') where id=fixture_id('stage8');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,city}','"Zurich"') where id=fixture_id('stage9');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{website}','"https://unrelated.example/film"') where id=fixture_id('stage10');
update ingestion_staging set reviewed_by=fixture_id('human') where id=fixture_id('stage11');
insert into content_revisions values('ingestion_staging',fixture_id('stage12'),'human');
update ingestion_staging set reviewed_at=now(),review_notes='auto-autonomy:v1 approved: validation passed with warnings only' where id=fixture_id('stage13');
update ingestion_staging set pipeline_run_id=fixture_id('live-run') where id=fixture_id('stage14');
insert into api_private.ingestion_domain_queue values(fixture_id('stage15'),now()+interval '10 minutes');
update events set review_status='pending' where id=fixture_id('event16');
update events set duplicate_of_id=fixture_id('canonical') where id=fixture_id('event17');
update ingestion_staging set source_name='untrusted-source' where id=fixture_id('stage18');
insert into review_queue values(fixture_id('hold'),'ingestion_staging',fixture_id('stage19'),null,'pending','{"manual_hold":true}');
update events set safety_gated=true where id=fixture_id('event20');
insert into admin_review_cases select fixture_id('mixed-case'),family,item,members||members,true,now() from admin_review_cases where id=fixture_id('case1');

select add_festival_fixture(n) from generate_series(21,35)n;
update ingestion_staging set normalized_data=jsonb_set(jsonb_set(normalized_data,'{website}',to_jsonb('https://www.festival.example/fr/film'::text)),'{metadata,url}',to_jsonb('https://www.festival.example/fr/film'::text)) where id=fixture_id('stage21');
update events set field_provenance='{"official_source":{"url":"https://WWW.FESTIVAL.EXAMPLE/de/film"}}' where id=fixture_id('event22');
update ingestion_staging set normalized_data=jsonb_set(jsonb_set(normalized_data,'{website}',to_jsonb('https://FESTIVAL.EXAMPLE/fr/film'::text)),'{metadata,url}',to_jsonb('https://FESTIVAL.EXAMPLE/fr/film'::text)) where id=fixture_id('stage23');
with refused(n,url) as(values
 (24,'https://festival.example.evil.com/fr/film'),(25,'http://festival.example/fr/film'),
 (26,'https://festival.example:444/fr/film'),(27,'https://other.festival.example/fr/film'),
 (28,'https://www.festival.example.evil.com/fr/film'),(29,'https://festival.example@evil.example/fr/film'),
 (30,'https://www2.festival.example/fr/film'),(31,'https://www.www.festival.example/fr/film'))
update ingestion_staging s set normalized_data=jsonb_set(jsonb_set(normalized_data,'{website}',to_jsonb(r.url)),'{metadata,url}',to_jsonb(r.url))
from refused r where s.id=fixture_id('stage'||r.n);
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{website}','"https://www.festival.example/fr/film"') where id=fixture_id('stage32');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{website}','null') where id=fixture_id('stage33');
update events set field_provenance='{}' where id=fixture_id('event34');
update events set field_provenance='{"official_source":{"url":"http://festival.example/de/film"}}' where id=fixture_id('event35');
do $before$begin
 assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='2','Host mismatch not reproduced before fix';
end $before$;
\ir ../../migrations/99991797333724_review_festival_host_aliases.sql
do $test$
declare r jsonb; originals jsonb; captures jsonb;
begin
 select jsonb_agg(to_jsonb(e) order by id) into originals from events e;
 select jsonb_agg(jsonb_build_object('id',id,'normalized',normalized_data,'raw',raw_data,'enriched',enriched_data) order by id) into captures from ingestion_staging;
 assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='5';
 assert (select count(*) from ingestion_staging where disposition<>'pending')=0, 'Dry run changed imports';
 assert api_private.reconcile_festival_occurrence_duplicates(0,false)->>'duplicate_imports'='0';
 update admin_automations set enabled=false;
 assert api_private.reconcile_festival_occurrence_duplicates(100,false)->>'skipped'='paused';
 update admin_automations set enabled=true;
 r:=api_private.run_review_automatic_resolution(100,false);
 assert r#>>'{festival_occurrence_duplicates,duplicate_imports}'='5';
 assert r#>>'{festival_occurrence_duplicates,cases_closed}'='5';
 assert (select active from admin_review_cases where id=fixture_id('mixed-case')), 'Mixed case hidden';
 assert originals=(select jsonb_agg(to_jsonb(e) order by id) from events e), 'Canonical content changed';
 assert captures=(select jsonb_agg(jsonb_build_object('id',id,'normalized',normalized_data,'raw',raw_data,'enriched',enriched_data) order by id) from ingestion_staging), 'Captured evidence changed';
 assert (select count(*) from ingestion_staging where disposition='skipped' and target_record_id=dedup_match_id)=5;
 assert (select count(*) from ingestion_staging where disposition='pending')=30, 'Conflict or human hold discarded';
 assert (select count(*) from admin_review_repairs where reason='festival_occurrence_duplicate:v1')=5;
 assert api_private.reconcile_festival_occurrence_duplicates(100,false)->>'duplicate_imports'='0', 'Not idempotent';
 assert not has_function_privilege('anon','api_private.reconcile_festival_occurrence_duplicates(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_festival_occurrence_duplicates(integer,boolean)','execute');
 raise notice 'Festival duplicates: exact identity, immutable canonical/captures, machine audit, source-case closure, 30 refusal cases including host impersonation, subdomains, credentials, ports, HTTP and mismatched captures; www/case aliases, dry run, idempotence, ACLs passed';
end $test$;
alter table cities add column name_i18n jsonb default '{}';
select add_festival_fixture(n) from generate_series(36,53)n;
insert into cities(id,country_id,name,duplicate_of_id,name_i18n)
select fixture_id('translated-city'||n),fixture_id('country'),'Berne',null,'{"de":"Bern"}'
from generate_series(36,53)n;
update events e set city_id=fixture_id('translated-city'||n)
from generate_series(36,53)n where e.id=fixture_id('event'||n);
update ingestion_staging set reviewed_at='2026-12-15T10:16Z',review_notes='auto-autonomy:v1 approved: validation passed with warnings only'
where id=fixture_id('stage36');
insert into admin_review_repairs select 'ingestion_staging',id,'autonomy_staging_approved',null,to_jsonb(s)
from ingestion_staging s where id=fixture_id('stage36');
update cities set name_i18n='{"de":" BERN "}' where id=fixture_id('translated-city37');
update cities set name_i18n='{"ja":"ベルン"}' where id=fixture_id('translated-city38');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,city}','"ベルン"') where id=fixture_id('stage38');
update cities set name_i18n='{"fr":"Berne"}' where id=fixture_id('translated-city39');
update cities set name_i18n='{"de":{"name":"Bern"}}' where id=fixture_id('translated-city40');
update cities set name_i18n='["Bern"]' where id=fixture_id('translated-city41');
update cities set name_i18n='{"ja":"ベルン"}' where id=fixture_id('translated-city42');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,city}','"東京"') where id=fixture_id('stage42');
update cities set name_i18n='{"de":""}' where id=fixture_id('translated-city43');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,city}','""') where id=fixture_id('stage43');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{location,country}','"DE"') where id=fixture_id('stage44');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{venue_name}','"Different cinema"') where id=fixture_id('stage45');
update ingestion_staging set reviewed_by=fixture_id('human') where id=fixture_id('stage46');
insert into content_revisions values('ingestion_staging',fixture_id('stage47'),'human');
insert into review_queue values(fixture_id('translated-hold'),'ingestion_staging',fixture_id('stage48'),null,'pending','{"manual_hold":true}');
update cities set duplicate_of_id=fixture_id('canonical-city') where id=fixture_id('translated-city49');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{title}','"Another film"') where id=fixture_id('stage50');
update ingestion_staging set normalized_data=jsonb_set(jsonb_set(normalized_data,'{website}','"https://impostor.example/film"'),'{metadata,url}','"https://impostor.example/film"') where id=fixture_id('stage51');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{start_date}','"2026-11-11T19:30Z"') where id=fixture_id('stage52');
update ingestion_staging set reviewed_at=now(),review_notes='auto-autonomy:v1 approved: validation passed with warnings only' where id=fixture_id('stage53');
do $before_translation$begin
 assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='0', 'Localized city mismatch not reproduced';
end $before_translation$;
\ir ../../migrations/99991797368038_review_festival_city_translations.sql
do $translated_city$
declare originals jsonb;captures jsonb;r jsonb;
begin
 select jsonb_agg(to_jsonb(e) order by id) into originals from events e;
 select jsonb_agg(jsonb_build_object('id',id,'normalized',normalized_data,'raw',raw_data,'enriched',enriched_data) order by id) into captures from ingestion_staging;
 assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='3';
 assert api_private.reconcile_festival_occurrence_duplicates(1,true)->>'duplicate_imports'='1', 'Preview exceeded batch bound';
 r:=api_private.reconcile_festival_occurrence_duplicates(1,false);
 assert r->>'duplicate_imports'='1' and r->>'cases_closed'='1';
 r:=api_private.run_review_automatic_resolution(100,false);
 assert r#>>'{festival_occurrence_duplicates,duplicate_imports}'='2';
 assert r#>>'{festival_occurrence_duplicates,cases_closed}'='2';
 assert originals=(select jsonb_agg(to_jsonb(e) order by id) from events e), 'Translated match changed canonical events';
 assert captures=(select jsonb_agg(jsonb_build_object('id',id,'normalized',normalized_data,'raw',raw_data,'enriched',enriched_data) order by id) from ingestion_staging), 'Translated match changed captured evidence';
 assert (select count(*) from ingestion_staging where disposition='skipped')=8;
 assert (select count(*) from ingestion_staging where disposition='pending')=45, 'Localized lookup discarded conflict or hold';
 assert (select count(*) from admin_review_repairs where reason='festival_occurrence_duplicate:v1')=8;
 assert api_private.reconcile_festival_occurrence_duplicates(100,false)->>'duplicate_imports'='0', 'Localized recovery replayed';
 raise notice 'Translated city duplicates: three exact saved-label matches, bounded recurring recovery, immutable events/captures, 45 conflict/hold refusals, Unicode mismatch and malformed-label guards passed';
end $translated_city$;
alter table events add column data_source text default 'festival-programme';
create table event_sources(id uuid primary key,event_id uuid references events(id),source_slug text,source_entity_id text,
 source_url text,payload jsonb,is_primary boolean);
select add_festival_fixture(n) from generate_series(54,83)n;
update events set field_provenance='{}' where id in(select fixture_id('event'||n) from generate_series(54,83)n);
insert into event_sources select fixture_id('primary-source'||n),fixture_id('event'||n),'festival-programme',
 fixture_id('edition')::text||'|https://festival.example/film|'||n,'https://festival.example/film',
 '{"normalized":{"metadata":{"source":"festival-programme"}},"raw":{"capture":"preserve"}}',true from generate_series(54,83)n;
update event_sources set source_url='https://WWW.FESTIVAL.EXAMPLE/film' where id=fixture_id('primary-source55');
update ingestion_staging set normalized_data=normalized_data||'{"manual_hold":false}' where id=fixture_id('stage56');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{metadata,editorial_review}','{"decision":"hold"}') where id=fixture_id('stage57');
update ingestion_staging set enriched_data='{"metadata":{"manual_hold":true}}' where id=fixture_id('stage58');
update event_sources set payload=payload||'{"metadata":{"manual_hold":false}}' where id=fixture_id('primary-source59');
update event_sources set is_primary=false where id=fixture_id('primary-source60');
update event_sources set source_slug='other' where id=fixture_id('primary-source61');
update event_sources set source_entity_id=fixture_id('other-edition')::text||'|source' where id=fixture_id('primary-source62');
update events set field_provenance='{"official_source":{"url":"https://other.example/film"}}' where id=fixture_id('event63');
with refused(n,url) as(values(64,'https://other.example/film'),(65,'http://festival.example/film'),
 (66,'https://user:secret@festival.example/film'),(67,'https://festival.example:444/film'))
update event_sources x set source_url=r.url from refused r where x.id=fixture_id('primary-source'||r.n);
insert into event_sources values(fixture_id('ambiguous-primary'),fixture_id('event68'),'other','other','https://festival.example/film','{}',true);
update events set safety_gated=true where id=fixture_id('event69');
update events set safety_gated=null where id=fixture_id('event70');
update events set data_source='other' where id=fixture_id('event71');
update event_sources set payload=payload||'{"metadata":{"requires_confirm":false}}' where id=fixture_id('primary-source72');
update ingestion_staging set enriched_data=enriched_data||'{"human_reviewed":false}' where id=fixture_id('stage73');
update ingestion_staging set normalized_data=jsonb_set(normalized_data,'{metadata,force_review}','true') where id=fixture_id('stage74');
update ingestion_staging set pipeline_run_id=fixture_id('live-run') where id=fixture_id('stage75');
insert into content_revisions values('ingestion_staging',fixture_id('stage76'),'human');
update ingestion_staging set reviewed_by=fixture_id('human') where id=fixture_id('stage77');
update admin_review_cases set members='{}' where id=fixture_id('case78');
update admin_review_cases set members=jsonb_build_array(jsonb_build_object('queue_type','staging','id',fixture_id('other-stage'))) where id=fixture_id('case79');
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,editorial_review}','{"decision":"hold"}') where id=fixture_id('primary-source80');
update event_sources set payload=payload||'{"enriched":{"metadata":{"manual_review_required":true}}}' where id=fixture_id('primary-source81');
update ingestion_staging set dedup_details='[]' where id=fixture_id('stage82');
do $$begin assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='0','Missing ledger proof was not reproduced';end$$;
\ir ../../migrations/99991797411073_review_festival_primary_sources.sql
create temp table ledger_records_before as select * from events;
create temp table ledger_sources_before as select * from event_sources;
create temp table ledger_staging_before as select * from ingestion_staging;
create temp table ledger_cases_before as select * from admin_review_cases;
create function fixture_break_primary_reconciliation() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('stage83') and new.disposition='skipped' then
  case current_setting('fixture.primary_failure',true)
   when 'source' then update public.ingestion_staging set raw_data='{"injected":true}' where id=new.id;
   when 'details' then update public.ingestion_staging set dedup_details=dedup_details||'{"injected":true}' where id=new.id;
   when 'event' then update public.events set title='Unexpected canonical mutation' where id=new.dedup_match_id;
   when 'ledger' then update public.event_sources set payload='{"injected":true}' where event_id=new.dedup_match_id;
   else null;
  end case;
 end if;return new;end$$;
create trigger fixture_break_primary_reconciliation after update of disposition on ingestion_staging
 for each row execute function fixture_break_primary_reconciliation();
do $primary_sources$
declare mode text;r jsonb;
begin
 assert api_private.reconcile_festival_occurrence_duplicates(100,true)->>'duplicate_imports'='5';
 foreach mode in array array['source','details','event','ledger'] loop
  perform set_config('fixture.primary_failure',mode,true);
  begin perform api_private.reconcile_festival_occurrence_duplicates(100,false);raise exception 'Expected primary-source rollback';
  exception when raise_exception then assert sqlerrm like 'Duplicate reconciliation changed %',sqlerrm;end;
  assert not exists(select 1 from ledger_records_before b full join events a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
  assert not exists(select 1 from ledger_sources_before b full join event_sources a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
  assert not exists(select 1 from ledger_staging_before b full join ingestion_staging a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
  assert not exists(select 1 from ledger_cases_before b full join admin_review_cases a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
  assert (select count(*)=8 from admin_review_repairs where reason='festival_occurrence_duplicate:v1');
 end loop;
 perform set_config('fixture.primary_failure','',true);
 update admin_automations set enabled=false;
 assert api_private.reconcile_festival_occurrence_duplicates(100,false)->>'skipped'='paused';
 update admin_automations set enabled=true;
 r:=api_private.reconcile_festival_occurrence_duplicates(100,false);
 assert r->>'duplicate_imports'='5' and r->>'cases_closed'='3',r::text;
 assert not exists(select 1 from ledger_records_before b full join events a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from ledger_sources_before b full join event_sources a using(id) where to_jsonb(b) is distinct from to_jsonb(a));
 assert not exists(select 1 from ledger_staging_before b join ingestion_staging a using(id)
  where to_jsonb(b)-array['disposition','target_record_id','processed_at','updated_at','dedup_details','review_notes']
   is distinct from to_jsonb(a)-array['disposition','target_record_id','processed_at','updated_at','dedup_details','review_notes']);
 assert (select count(*)=25 from ingestion_staging where id in(select fixture_id('stage'||n) from generate_series(54,83)n) and disposition='pending');
 assert (select bool_and(active) from admin_review_cases where id in(fixture_id('case78'),fixture_id('case79')));
 assert not exists(select 1 from ingestion_staging where id in(fixture_id('stage54'),fixture_id('stage55'),fixture_id('stage78'),fixture_id('stage79'),fixture_id('stage83'))
  and (dedup_details#>>'{exact_occurrence,publisher_source,policy}' is distinct from 'festival_primary_source:v1'
   or dedup_details#>>'{exact_occurrence,human_reviewed}' is distinct from 'false'));
 assert api_private.reconcile_festival_occurrence_duplicates(100,false)->>'duplicate_imports'='0';
 assert not has_function_privilege('authenticated','api_private.festival_primary_source_proof(uuid,text,boolean)','execute');
 assert not has_function_privilege('anon','api_private.festival_primary_source_proof(uuid,text,boolean)','execute');
 raise notice 'Primary-source duplicates: exact occurrence plus unique same-edition primary ledger, immutable events/ledger/captures, 25 source/privacy/manual/conflict refusals, four post-trigger rollback paths, malformed/mismatched cases retained, pause/replay and ACLs passed';
end $primary_sources$;
rollback;
