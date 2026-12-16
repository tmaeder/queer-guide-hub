#!/usr/bin/env python3
"""Exercise the real migration in a disposable PostgreSQL cluster."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
schema = """
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid()returns uuid language sql as 'select null::uuid';
create function assert_admin_or_internal()returns void language sql as 'select';
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,country_id uuid,duplicate_of_id uuid);
create table venues(id uuid primary key,city_id uuid,country_id uuid,duplicate_of_id uuid);
create table events(id uuid primary key,title text,description text,start_date timestamptz,external_id text,
 data_source text,venue_id uuid,city_id uuid,country_id uuid,duplicate_of_id uuid,
 is_recurring boolean default false,series_key text);
create table event_sources(id uuid primary key,event_id uuid,source_slug text,source_entity_id text,source_url text,payload_hash text,payload jsonb);
create table event_quality_issues(id uuid primary key,event_id uuid,status text default 'open',detector text default 'event-quality-scan',issue_code text default 'DESCRIPTION_REUSED',
 reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text,evidence jsonb default '{"original":"do not replace"}');
create table event_quality_current(event_id uuid primary key,open_issue_codes text[],issue_codes text[]);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table admin_automations(slug text,enabled boolean);
insert into admin_automations values('review_automatic_resolution',true);
create function event_quality_description_fingerprint(text)returns text language sql immutable as 'select md5($1)';
create function event_quality_findings(p_event_id uuid)returns table(issue_code text)language sql set search_path=public as $body$
 with e as(select *,10 description_reuse_count from events where id=p_event_id)
 select 'DESCRIPTION_REUSED' from e where coalesce(description_reuse_count,0)>=10 and coalesce(is_recurring,false)=false and series_key is null
$body$;
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean)returns jsonb language plpgsql as $body$
declare v_limit integer:=p_batch;
begin
 return jsonb_build_object('dry_run',p_dry_run,'existing_result',true);
end $body$;
insert into countries values(md5('DE')::uuid,'DE'),(md5('FR')::uuid,'FR');
insert into cities values(md5('city')::uuid,md5('DE')::uuid,null);
insert into venues values(md5('venue')::uuid,md5('city')::uuid,md5('DE')::uuid,null);
-- Distinct description clusters isolate every negative source boundary.
insert into events(id,title,description,start_date,external_id,data_source,venue_id,city_id,country_id)
 select md5(g||':'||d)::uuid,'Program '||g,'Complete source copy '||g,
  ('2026-10-01 15:00+00'::timestamptz+make_interval(days=>d)),
  'mix/program-'||g||'/'||to_char(('2026-10-01 15:00+00'::timestamptz+make_interval(days=>d)) at time zone 'Europe/Berlin','YYYY-MM-DD/HH24:MI'),
  'siegessaeule',md5('venue')::uuid,md5('city')::uuid,md5('DE')::uuid
 from generate_series(1,15)g cross join generate_series(1,3)d;
insert into event_sources
 select e.id,e.id,'siegessaeule',e.external_id,'https://www.siegessaeule.de/termine/'||e.external_id||'/',repeat('a',64),
  jsonb_build_object('raw',jsonb_build_object('source','siegessaeule','url','https://www.siegessaeule.de/termine/'||e.external_id||'/'),
   'normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'description',e.description,'start_date',e.start_date,
    'location',jsonb_build_object('country','DE','timezone','Europe/Berlin'),
    'metadata',jsonb_build_object('series',split_part(e.external_id,'/',1)||'/'||split_part(e.external_id,'/',2),
     'source','siegessaeule','url','https://www.siegessaeule.de/termine/'||e.external_id||'/')))from events e;
-- A single bad sibling must keep its entire reuse cluster under review.
update event_sources set source_slug='unrelated'where id=md5('2:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,title}','"Other program"')where id=md5('3:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"2026-10-02T17:30:00+02:00"')where id=md5('4:1')::uuid;
update event_sources set payload_hash='bad'where id=md5('5:1')::uuid;
update events set country_id=md5('FR')::uuid where id=md5('6:1')::uuid;
update events set venue_id=null where id=md5('7:1')::uuid;
update event_sources set source_url='https://untrusted.example/termine/'where id=md5('8:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,description}','"Different captured copy"')where id=md5('9:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,series}','"mix/other-program"')where id=md5('10:1')::uuid;
delete from event_sources where id=md5('11:1')::uuid;
-- A NULL fact cannot be ignored by bool_and and accidentally approve the cluster.
update events set title=null where id=md5('12:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,location,timezone}','"UTC"')where id=md5('13:1')::uuid;
-- Only two distinct current instants, even though there are three rows.
delete from events where id=md5('14:3')::uuid;
-- German DST ends 2026-10-25: URL uses Berlin local time, not UTC.
update events set start_date='2026-10-25T15:00:00Z',external_id='mix/program-15/2026-10-25/16:00'where id=md5('15:1')::uuid;
update event_sources s set source_entity_id=e.external_id,source_url='https://www.siegessaeule.de/termine/'||e.external_id||'/',
 payload=jsonb_set(jsonb_set(jsonb_set(jsonb_set(payload,'{normalized,start_date}',to_jsonb(e.start_date)),
 '{normalized,sourceId}',to_jsonb(e.external_id)),'{normalized,metadata,url}',to_jsonb('https://www.siegessaeule.de/termine/'||e.external_id||'/')),
 '{raw,url}',to_jsonb('https://www.siegessaeule.de/termine/'||e.external_id||'/'))from events e where e.id=s.id and e.id=md5('15:1')::uuid;
insert into event_quality_issues(id,event_id)select id,id from events;
update event_quality_issues set reviewed_at=now()where id=md5('1:1')::uuid;
update event_quality_issues set detector='external-detector'where id=md5('1:2')::uuid;
insert into event_quality_current select id,array['DESCRIPTION_REUSED','KEEP_OTHER'],array['DESCRIPTION_REUSED','KEEP_OTHER']from events;
create table original_events as select id,to_jsonb(e)value from events e;
create table original_sources as select id,to_jsonb(s)value from event_sources s;
-- Disallow even an attempted event mutation by the resolver.
create function forbid_event_write()returns trigger language plpgsql as 'begin raise exception ''Unexpected event mutation'';end';
create trigger no_event_write before update or delete on events for each row execute function forbid_event_write();
"""
paths = list((ROOT/'supabase/migrations').glob('*_event_quality_publisher_occurrence_copy.sql'))
assert len(paths)==1
checks = """
do $check$
declare result jsonb;
begin
 if not api_private.event_description_reuse_expected(md5('1:3')::uuid)
  or not api_private.event_description_reuse_expected(md5('15:1')::uuid)then raise exception 'Expected publisher series not recognized';end if;
 if exists(select 1 from events where title not in('Program 1','Program 15')and api_private.event_description_reuse_expected(id))then raise exception 'Source contradiction was accepted';end if;
 result:=api_private.run_review_automatic_resolution(200,true);
 if result->>'publisher_description_findings'<>'4' or exists(select 1 from admin_review_repairs)then raise exception 'Dry run changed data or count: %',result;end if;
 update admin_automations set enabled=false;
 result:=api_private.reconcile_publisher_event_copy(200,false);
 if result->>'publisher_copy_skipped'<>'paused' or exists(select 1 from admin_review_repairs)then raise exception 'Pause ignored';end if;
 update admin_automations set enabled=true;
 result:=api_private.run_review_automatic_resolution(200,false);
 if result->>'publisher_description_findings'<>'4' or result->>'existing_result'<>'true'then raise exception 'Integration failed %',result;end if;
 if exists(select 1 from event_quality_issues where status='resolved'and event_id not in(md5('1:3')::uuid,md5('15:1')::uuid,md5('15:2')::uuid,md5('15:3')::uuid))then raise exception 'Protected finding resolved';end if;
 if exists(select 1 from event_quality_issues where evidence<>'{"original":"do not replace"}'::jsonb or reviewed_by is not null)then raise exception 'Evidence or review attribution changed';end if;
 if exists(select 1 from event_quality_current where not('KEEP_OTHER'=any(open_issue_codes))or not('KEEP_OTHER'=any(issue_codes)))then raise exception 'Unrelated current finding changed';end if;
 if(select count(*)from admin_review_repairs where previous_value->>'status'='open'and next_value->>'status'='resolved'and previous_value->'evidence'=next_value->'evidence')<>4 then raise exception 'Before/after audit missing';end if;
 if exists(select 1 from original_events o join events e using(id)where o.value<>to_jsonb(e))or exists(select 1 from original_sources o join event_sources s using(id)where o.value<>to_jsonb(s))then raise exception 'Content changed';end if;
 result:=api_private.run_review_automatic_resolution(200,false);
 if result->>'publisher_description_findings'<>'0'then raise exception 'Resolver is not idempotent';end if;
 if has_function_privilege('anon','api_private.reconcile_publisher_event_copy(integer,boolean)','execute')or has_function_privilege('authenticated','api_private.event_description_reuse_expected(uuid)','execute')then raise exception 'Browser execution granted';end if;
end $check$;
-- Source changes restore the native finding rather than permanently dismiss it.
update event_sources set payload=jsonb_set(payload,'{normalized,title}','"Changed"')where id=md5('1:3')::uuid;
do $check$begin
 if not exists(select 1 from event_quality_findings(md5('1:3')::uuid)where issue_code='DESCRIPTION_REUSED')then raise exception 'Source change did not restore finding';end if;
end $check$;
"""
sql=schema+paths[0].read_text()+checks
ticketmaster_fixture = """
alter table cities add column name text;
alter table venues add column name text;
alter table events add column venue_name text;
insert into countries values(md5('US')::uuid,'US');
insert into cities values(md5('vegas')::uuid,md5('US')::uuid,null,'Las Vegas');
insert into events(id,title,description,start_date,external_id,data_source,venue_name,city_id,country_id)
 select md5('tm:'||g||':'||d)::uuid,'Production '||g,'Complete production description '||g,
  '2026-10-01 15:00+00'::timestamptz+make_interval(days=>d),'tm:'||g||':'||d,
  'ticketmaster','Flamingo Showroom',md5('vegas')::uuid,md5('US')::uuid
 from generate_series(1,4) g cross join generate_series(1,3) d;
insert into event_sources
 select id,id,data_source,external_id,null,repeat('b',64),
  jsonb_build_object('raw',jsonb_build_object('id',external_id,'name',title,'info',description,
   'url','https://www.ticketmaster.com/show/event/'||upper(md5(external_id)),
   'dates',jsonb_build_object('start',jsonb_build_object('dateTime',start_date)),
   '_embedded','{"venues":[{"id":"KovZpZAJanIA","name":"Flamingo Showroom","city":{"name":"Las Vegas"},"country":{"countryCode":"US"}}],"attractions":[{"id":"K8vZ917b-t7"},{"id":"K8vZ9178HlV"}]}'::jsonb))
 from events where data_source='ticketmaster';
update event_sources set payload=jsonb_set(payload,'{raw,_embedded,venues,0,id}','"another-venue"')
 where source_entity_id='tm:2:1';
update event_sources set payload=jsonb_set(payload,'{raw,dates,start,dateTime}','"2026-10-02T10:00:00Z"')
 where source_entity_id='tm:3:1';
update event_sources set payload=jsonb_set(payload,'{raw,_embedded,attractions,0,id}','"another-production"')
 where source_entity_id='tm:4:1';
insert into event_quality_issues(id,event_id) select id,id from events where data_source='ticketmaster';
"""
ticketmaster_checks = """
do $check$
declare result jsonb;
begin
 if exists(select 1 from events where data_source='ticketmaster' and
  api_private.event_description_reuse_expected(id) is distinct from (title='Production 1'))
 then raise exception 'Ticketmaster cluster proof misclassified a fixture';end if;
 result:=api_private.run_review_automatic_resolution(200,true);
 if result->>'publisher_description_findings'<>'3' then raise exception 'Unexpected dry run: %',result;end if;
 result:=api_private.run_review_automatic_resolution(200,false);
 if result->>'publisher_description_findings'<>'3' then raise exception 'Unexpected apply: %',result;end if;
 if (select count(*) from admin_review_repairs where next_value->>'resolution' like '%ticketmaster.com/show/event/%')<>3
 then raise exception 'Missing publisher URLs from the repair journal';end if;
 if exists(select 1 from event_quality_issues i join events e on e.id=i.event_id where e.data_source='ticketmaster'
  and (i.status='resolved') is distinct from (e.title='Production 1')) then raise exception 'Wrong issue resolution';end if;
end $check$;
"""
ticketmaster_migration = ROOT/'supabase/migrations/99991793933400_ticketmaster_occurrence_copy.sql'
sql += ticketmaster_fixture + ticketmaster_migration.read_text() + ticketmaster_checks
recurring_copy_fixture = """
alter table events add column city text;
create table content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create function city_canonical_key(text)returns text language sql immutable as 'select lower($1)';
insert into countries values(md5('CH')::uuid,'CH');
insert into cities values(md5('zurich')::uuid,md5('CH')::uuid,null,'Zurich');
insert into events(id,title,description,start_date,external_id,data_source,city_id,country_id,city)
 select md5('haz:'||g||':'||d)::uuid,'Recurring program '||g,'Complete publisher program description '||g,
  case when g=5 then '2026-10-01 21:30+00'::timestamptz+make_interval(hours=>d)
   else '2026-10-01 15:00+00'::timestamptz+make_interval(days=>d) end,
  'program-'||chr(96+g)||'-'||d,
  'haz-ch',md5('zurich')::uuid,md5('CH')::uuid,'Zurich'
 from generate_series(1,5) g cross join generate_series(1,3) d;
insert into event_sources
 select e.id,e.id,e.data_source,e.external_id,'https://haz.ch/event/'||e.external_id||'/',repeat('c',64),
  jsonb_build_object('raw',jsonb_build_object('slug',e.external_id,'title',e.title,'url','https://haz.ch/event/'||e.external_id||'/'),
   'normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'description',e.description,'start_date',e.start_date,
    'location',jsonb_build_object('city','Zurich','country','CH','timezone','Europe/Zurich'),
    'metadata',jsonb_build_object('source','haz-ch','url','https://haz.ch/event/'||e.external_id||'/','venue_source_id','room|zurich')))
 from events e where e.data_source='haz-ch';
-- The exact publisher occurrence may have a second source alias.
insert into event_sources
 select md5('alias')::uuid,event_id,source_slug,'alternate-url',source_url,payload_hash,payload
 from event_sources where id=md5('haz:1:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,venue_source_id}','"different-room"')
 where id=md5('haz:2:1')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"2026-12-12T15:00:00Z"')
 where id=md5('haz:3:1')::uuid;
insert into content_revisions values('events',md5('haz:4:1')::uuid,'human',array['description']);
insert into event_quality_issues(id,event_id) select id,id from events where data_source='haz-ch';
update event_quality_issues set evidence=evidence||'{"manual_hold":true}' where event_id=md5('haz:4:2')::uuid;
"""
recurring_copy_checks = """
do $check$
declare result jsonb;
begin
 if exists(select 1 from events e where e.data_source='haz-ch' and
  api_private.event_description_reuse_expected(e.id) is distinct from
   (e.title='Recurring program 1' or e.id=md5('haz:4:3')::uuid))
 then raise exception 'Recurring publisher cases misclassified';end if;
 result:=api_private.run_review_automatic_resolution(200,true);
 if result->>'publisher_description_findings'<>'4' then raise exception 'Recurring dry run %',result;end if;
 result:=api_private.run_review_automatic_resolution(200,false);
 if result->>'publisher_description_findings'<>'4' then raise exception 'Recurring apply %',result;end if;
 if (select count(*) from admin_review_repairs where next_value->>'resolution' like '%"publisher_occurrences": {"series": "program-%')<>4
 then raise exception 'Missing recurring evidence in the repair journal';end if;
 result:=api_private.run_review_automatic_resolution(200,false);
 if result->>'publisher_description_findings'<>'0' then raise exception 'Recurring repeat %',result;end if;
end $check$;
update event_sources set payload=jsonb_set(payload,'{normalized,description}','"Different captured text"')
 where id=md5('haz:1:1')::uuid;
do $check$begin
 if not exists(select 1 from event_quality_findings(md5('haz:1:3')::uuid) where issue_code='DESCRIPTION_REUSED')
 then raise exception 'Changed peer must restore finding';end if;
end $check$;
"""
recurring_migration = next((ROOT/'supabase/migrations').glob('*_review_recurring_publisher_copy.sql'))
sql += recurring_copy_fixture + recurring_migration.read_text() + recurring_copy_checks
source_filter_fixture = """
-- Reopen native positive cohorts; retain every existing negative boundary.
update event_quality_issues i set status='open',resolved_at=null,resolution=null
 where exists(select 1 from events e where e.id=i.event_id and
  (e.title='Program 15' or e.title='Production 1' or e.id=md5('haz:4:3')::uuid));
insert into events(id,title,description,data_source)
 select md5('unsupported:'||g)::uuid,'Unverified tour '||g,repeat('Publisher tour text ',1000),'trips-tours'
 from generate_series(1,300) g;
insert into event_quality_issues(id,event_id)
 select id,id from events where data_source='trips-tours';
create table filter_expected as select i.id from event_quality_issues i join events e on e.id=i.event_id
 where i.status='open' and i.detector='event-quality-scan' and i.reviewed_by is null
 and i.reviewed_at is null and i.resolution is null
 and not coalesce(i.evidence,'{}') ?| array['manual_hold','manual_review_required']
 and api_private.event_description_reuse_expected(e.id);
create table filter_original_events as select id,to_jsonb(e) value from events e;
create table filter_original_sources as select id,to_jsonb(s) value from event_sources s;
create table filter_original_issues as select id,to_jsonb(i) value from event_quality_issues i;
create table filter_original_audits as select count(*) n from admin_review_repairs;
alter function api_private.event_description_reuse_expected(uuid) rename to fixture_native_reuse_expected;
create function api_private.event_description_reuse_expected(p_id uuid) returns boolean language plpgsql as $body$
begin
 if exists(select 1 from public.events where id=p_id and data_source='trips-tours') then
  raise exception 'Unsupported publisher contract evaluated';
 end if;
 return api_private.fixture_native_reuse_expected(p_id);
end $body$;
do $check$begin
 begin
  perform api_private.reconcile_publisher_event_copy(200,true);
  raise exception 'Old resolver did not reproduce unsupported-source evaluation';
 exception when raise_exception then
  if sqlerrm<>'Unsupported publisher contract evaluated' then raise;end if;
 end;
end $check$;
"""
source_filter_checks = """
do $check$
declare result jsonb;expected integer;
begin
 select count(*) into expected from filter_expected;
 if expected<>7 then raise exception 'Native positive cohorts changed: %',expected;end if;
 result:=api_private.reconcile_publisher_event_copy(200,true);
 if (result->>'publisher_description_findings')::integer<>expected
  or exists(select 1 from filter_original_issues o join event_quality_issues i using(id) where o.value<>to_jsonb(i))
 then raise exception 'Filtered preview changed eligibility or issues: %',result;end if;
 result:=api_private.reconcile_publisher_event_copy(200,false);
 if (result->>'publisher_description_findings')::integer<>expected then raise exception 'Filtered apply: %',result;end if;
 if exists(select 1 from filter_original_issues o join event_quality_issues i using(id)
  where not exists(select 1 from filter_expected x where x.id=i.id) and o.value<>to_jsonb(i))
 then raise exception 'Unsupported or held issue changed';end if;
 if exists(select 1 from filter_expected x join event_quality_issues i using(id) where i.status<>'resolved')
  or (select count(*) from admin_review_repairs)-(select n from filter_original_audits)<>expected
 then raise exception 'Filtered resolution or journal missing';end if;
 if exists(select 1 from filter_original_events o join events e using(id) where o.value<>to_jsonb(e))
  or exists(select 1 from filter_original_sources o join event_sources s using(id) where o.value<>to_jsonb(s))
 then raise exception 'Filtered resolver changed canonical data';end if;
 result:=api_private.reconcile_publisher_event_copy(200,false);
 if result->>'publisher_description_findings'<>'0' then raise exception 'Filtered replay: %',result;end if;
end $check$;
"""
source_filter_migration = ROOT/'supabase/migrations/99991797384686_review_publisher_copy_source_filter.sql'
sql += source_filter_fixture + source_filter_migration.read_text() + source_filter_checks
with tempfile.TemporaryDirectory(prefix='qg-publisher-copy-') as tmp:
 data=Path(tmp)/'data'
 subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale'],check=True,stdout=subprocess.DEVNULL)
 subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-l',str(Path(tmp)/'postgres.log'),'-o',f'-k {tmp} -p 55492 -c listen_addresses=','-w','start'],check=True,stdout=subprocess.DEVNULL)
 try:
  subprocess.run([str(PG/'psql'),'-h',tmp,'-p','55492','-d','postgres','-v','ON_ERROR_STOP=1'],input=sql,text=True,check=True,stdout=subprocess.DEVNULL)
 finally:
  subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: 15 source cohorts, DST, detector integration, pause, ownership, evidence, audit, replay, source-change reopening and 300 unsupported-source exclusions')
