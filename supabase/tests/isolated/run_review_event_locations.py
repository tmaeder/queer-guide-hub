#!/usr/bin/env python3
"""Exercise event location review transactions in an isolated PostgreSQL cluster."""
import os
from pathlib import Path
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991797417674_review_event_locations.sql'
SCHEMA = r"""
create schema auth; create schema api_private; create schema extensions;
create extension pg_trgm schema extensions;
create role anon; create role authenticated;
create type public.app_role as enum('admin');
create function public.id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function auth.uid() returns uuid language sql as $$select public.id('admin')$$;
create function public.has_role_jwt(app_role) returns boolean language sql as $$select current_setting('test.admin',true)='yes'$$;
create function public.review_case_can_read(text) returns boolean language sql as $$select current_setting('test.case_access',true)='yes'$$;
create function public.review_case_sources_authorized(jsonb) returns boolean language sql as $$select current_setting('test.source_access',true)='yes'$$;
create function public.normalize_name(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create function public.city_canonical_key(text) returns text language sql immutable as $$select lower(regexp_replace($1,'[^[:alnum:]]+',' ','g'))$$;
create function public.generate_slug(text) returns text language sql immutable as $$select lower(regexp_replace($1,'[^[:alnum:]]+','-','g'))$$;
create table public.countries(id uuid primary key,name text,code text);
create table public.cities(id uuid primary key,name text,country_id uuid,duplicate_of_id uuid,timezone text);
create table public.geo_places(id uuid primary key,place_type text,parent_id uuid,name text,slug text,latitude numeric,longitude numeric,
 city_id uuid,country_id uuid,duplicate_of_id uuid,data_source text,seo_indexable boolean default true);
create table public.geo_landmark_profiles(place_id uuid primary key references public.geo_places,landmark_kind text check(landmark_kind in ('park','landmark','other')),
 address text,website text,needs_review boolean default true,closure_status text default 'open',created_by uuid,updated_by uuid);
create function public.derive_landmark() returns trigger language plpgsql as $$begin
 new.city_id:=new.parent_id;select country_id into new.country_id from public.cities where id=new.parent_id;return new;end$$;
create trigger derive_landmark before insert on public.geo_places for each row execute function public.derive_landmark();
create table public.organizations(id uuid primary key,name text,status text);
create table public.venues(id uuid primary key default gen_random_uuid(),name text,address text,category text,slug text,website text,organization_id uuid,
 city text,country text,city_id uuid,country_id uuid,latitude numeric,longitude numeric,postal_code text,timezone text,
 duplicate_of_id uuid,closed_at timestamptz,review_status text);
create table public.events(id uuid primary key,title text,start_date timestamptz,status text,venue_id uuid,venue_name text,address text,
 city text,country text,city_id uuid,country_id uuid,postal_code text,timezone text,latitude numeric,longitude numeric,
 duplicate_of_id uuid,field_provenance jsonb,updated_at timestamptz,website text,ticket_url text,data_source text,external_id text);
create table public.event_sources(event_id uuid,source_slug text,source_entity_id text,payload_hash text,payload jsonb,source_url text);
create table public.review_queue(id uuid primary key,entity_type text,entity_id uuid,review_type text,status text,details jsonb,resolved_by uuid,resolved_at timestamptz);
create table public.event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text,resolution text,resolved_at timestamptz,reviewed_at timestamptz,reviewed_by uuid);
create table public.event_quality_current(event_id uuid,issue_codes text[],open_issue_codes text[]);
create table public.admin_review_cases(id uuid primary key,family text,required_role text,fingerprint text,active boolean,item jsonb,members jsonb,updated_at timestamptz);
create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
create table public.source_items(id uuid primary key,item jsonb);
create function public.admin_review_item(text,uuid) returns jsonb language sql as $$select item from public.source_items where id=$2$$;
create function public.get_event_venue_review_context(uuid,text) returns jsonb language sql as $$
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'updated_at',e.updated_at,'venue_id',e.venue_id,'venue_name',e.venue_name),
 'publisher_location',jsonb_build_object('source_url','https://source.test/event')) from public.events e where id=$1$$;
-- Existing CMS transaction boundary: the new review must call it rather than
-- create orphan venue identities. Full CMS behavior has its own integration suite.
create function public.cms_organisation_save(uuid,jsonb,jsonb,timestamptz) returns jsonb language plpgsql as $$
declare org_id uuid:=gen_random_uuid(); loc jsonb:=$3->0;begin
 insert into public.organizations values(org_id,$2->>'name',$2->>'status');
 insert into public.venues(name,address,category,organization_id,city,country,city_id,country_id,latitude,longitude,review_status)
 values(loc->>'name',loc->>'address',loc->>'category',org_id,loc->>'city',loc->>'country',(loc->>'city_id')::uuid,(loc->>'country_id')::uuid,
 (loc->>'latitude')::numeric,(loc->>'longitude')::numeric,loc->>'review_status');
 return jsonb_build_object('id',org_id);end$$;
create function public.find_event_venue_candidates(integer,boolean) returns setof uuid language sql as $$
 select e.id from public.events e WHERE e.venue_id IS NULL AND nullif(btrim(e.venue_name),'') is not null$$;
create function public.event_quality_findings(uuid) returns setof text language sql as $$
 with e as(select * from public.events where id=$1) select 'NAMED_VENUE_UNLINKED'::text
 from e where nullif(btrim(venue_name),'') is not null and venue_id is null$$;
create function api_private.link_event_venues(integer,boolean,boolean) returns jsonb language plpgsql as $$begin
 update public.events e set venue_id=a.venue_id from(select public.id('event') event_id,public.id('venue') venue_id) a
 WHERE e.id = a.event_id AND e.venue_id IS NULL;return '{"ok":true}';end$$;
create function public.fail_audit() returns trigger language plpgsql as $$begin
 if current_setting('test.fail_audit',true)='yes' then raise exception 'Audit unavailable';end if;return new;end$$;
create trigger fail_audit before insert on public.admin_review_decisions for each row execute function public.fail_audit();
create function public.expect_error(command text,expected text) returns void language plpgsql as $$begin
 begin execute command;exception when others then
  if position(expected in sqlerrm)=0 then raise exception 'Wrong failure: %',sqlerrm;end if;return;end;
 raise exception 'Expected rejection: %',expected;end$$;
insert into public.countries values(public.id('country'),'Switzerland','CH'),(public.id('other-country'),'Germany','DE');
insert into public.cities values(public.id('city'),'Zürich',public.id('country'),null,'Europe/Zurich'),
 (public.id('other-city'),'Berlin',public.id('other-country'),null,'Europe/Berlin');
"""
CHECKS = r"""
set test.admin='yes';set test.case_access='yes';set test.source_access='yes';set test.fail_audit='no';
create function public.reset_review() returns void language plpgsql as $$begin
 truncate public.events,public.geo_landmark_profiles,public.geo_places,public.venues,public.organizations,public.review_queue,
 public.event_quality_issues,public.event_quality_current,public.admin_review_cases,public.admin_review_decisions,public.source_items;
 insert into public.events(id,title,start_date,status,venue_name,address,city,country,city_id,country_id,latitude,longitude,updated_at)
 values(public.id('event'),'Pride march','2027-06-01','active','Meeting Hall','42 Main Street','Zürich','CH',public.id('city'),public.id('country'),47.37,8.54,'2026-12-01');
 insert into public.venues(id,name,address,city_id,country_id,latitude,longitude)
 values(public.id('venue'),'Meeting Hall','42 Main Street',public.id('city'),public.id('country'),47.37,8.54);
 insert into public.geo_places(id,place_type,parent_id,name,slug,latitude,longitude)
 values(public.id('landmark'),'landmark',public.id('city'),'Meeting Park','meeting-park',47.37,8.54);
 insert into public.geo_landmark_profiles(place_id,landmark_kind,address,needs_review) values(public.id('landmark'),'park','Park entrance',false);
 insert into public.event_quality_issues(id,event_id,issue_code,status) values(public.id('finding'),public.id('event'),'NAMED_VENUE_UNLINKED','open');
 insert into public.review_queue(id,entity_type,entity_id,review_type,status) values(public.id('sibling'),'event',public.id('event'),'venue_link_candidate','pending');
 insert into public.event_quality_current values(public.id('event'),array['NAMED_VENUE_UNLINKED','OTHER'],array['NAMED_VENUE_UNLINKED','OTHER']);
 insert into public.source_items values(public.id('finding'),jsonb_build_object('id',public.id('finding'),'queue_type','event-quality','entity_id',public.id('event'),'meta',jsonb_build_object('issue_code','NAMED_VENUE_UNLINKED')));
 insert into public.admin_review_cases values(public.id('case'),'venue','admin','fresh',true,jsonb_build_object('entity_id',public.id('event')),
 jsonb_build_array((select item from public.source_items)),now());
end$$;
create function public.decide(kind text,fields jsonb default '{}',new_location jsonb default null) returns jsonb language sql as $$
 select public.admin_review_match_event_location('event-quality',public.id('finding'),'2026-12-01',kind,
 case when new_location is null and kind<>'outdoor' then public.id(kind) end,fields,new_location)$$;
select public.reset_review();
do $$declare context jsonb;begin
 context:=public.get_event_location_review_context(public.id('event'),null,'{}');
 if jsonb_array_length(context->'candidates')<>2 or not exists(select 1 from jsonb_array_elements(context->'candidates') x where x->>'kind'='landmark') then raise exception 'Missing venue or nearby landmark candidate';end if;
 context:=public.get_event_location_review_context(public.id('event'),'Park','{}');
 if jsonb_array_length(context->'candidates')<>1 or context#>>'{candidates,0,kind}'<>'landmark' then raise exception 'Landmark search failed';end if;
 context:=public.get_event_location_review_context(public.id('event'),null,jsonb_build_object('city_id',public.id('other-city'),'country_id',public.id('other-country')));
 if jsonb_array_length(context->'candidates')<>0 or not exists(select 1 from public.events where city_id=public.id('city')) then raise exception 'Draft search wrote to event or leaked another city';end if;
end$$;
update public.events set latitude=0,longitude=0;
do $$declare context jsonb;begin
 context:=public.get_event_location_review_context(public.id('event'));
 if context->>'location_error' is null or context#>>'{event,id}' is null then raise exception 'Invalid location cannot be repaired inline';end if;
 context:=public.get_event_location_review_context(public.id('event'),null,'{"latitude":47.37,"longitude":8.54}');
 if context->>'location_error' is not null or (select latitude from public.events)<>0 then raise exception 'Draft correction failed or was saved early';end if;
end$$;
select public.reset_review();
set test.admin='no';
select public.expect_error($q$select public.decide('landmark')$q$,'Admin account required');
select public.expect_error($q$select public.get_event_location_review_context(public.id('event'))$q$,'Admin account required');
set test.admin='yes';
select public.expect_error($q$select public.admin_review_match_event_location('event-quality',public.id('finding'),'2026-12-02','landmark',public.id('landmark'))$q$,'Event changed');
select public.expect_error($q$select public.decide('landmark',jsonb_build_object('country_id',public.id('other-country')))$q$,'selected country');
select public.expect_error($q$select public.decide('landmark','{"status":"archived"}')$q$,'Only event location fields');
select public.expect_error($q$select public.decide('outdoor','{"latitude":0,"longitude":0}')$q$,'valid map point');
select public.expect_error($q$select public.decide('outdoor','{"latitude":91}')$q$,'valid map point');
select public.expect_error($q$select public.decide('outdoor','{"timezone":"Bad/Timezone"}')$q$,'valid timezone');
select public.decide('landmark','{"venue_name":"Park north gate","address":"North park entrance","latitude":47.38,"longitude":8.55}');
do $$begin
 if not exists(select 1 from public.events where landmark_id=public.id('landmark') and location_kind='landmark' and venue_id is null and venue_name='Park north gate' and address='North park entrance' and latitude=47.38 and longitude=8.55)
 or exists(select 1 from public.event_quality_issues where status='open') or exists(select 1 from public.review_queue where status='pending')
 or not exists(select 1 from public.event_quality_current where open_issue_codes=array['OTHER']) then raise exception 'Landmark decision lost linkage or review scope';end if;
 if exists(select 1 from public.event_quality_findings(public.id('event'))) or exists(select 1 from public.find_event_venue_candidates(10,true)) then raise exception 'Non-venue location requeued';end if;
 perform api_private.link_event_venues(10,true,false);
 if exists(select 1 from public.events where venue_id is not null) then raise exception 'Automatic venue matching overwrote landmark';end if;
end$$;
select public.reset_review();
select public.decide('outdoor','{"venue_name":"North gate assembly point","address":"River path","latitude":47.38,"longitude":8.55}');
do $$begin if not exists(select 1 from public.events where location_kind='outdoor' and venue_id is null and landmark_id is null and venue_name='North gate assembly point' and latitude=47.38)
 or exists(select 1 from public.event_quality_findings(public.id('event'))) then raise exception 'Outdoor point was not saved or was requeued';end if;end$$;
select public.reset_review();
select public.decide('venue');
do $$begin if not exists(select 1 from public.events where venue_id=public.id('venue') and location_kind='venue') then raise exception 'Venue matching regressed';end if;end$$;
select public.reset_review();
select public.expect_error($q$select public.decide('venue','{}','{"name":"Meeting Hall"}')$q$,'matching venue already exists');
select public.expect_error($q$select public.decide('landmark','{}','{"name":"Meeting Park"}')$q$,'matching landmark already exists');
select public.expect_error($q$select public.decide('venue','{"address":""}','{"name":"New Hall"}')$q$,'street address');
set test.fail_audit='yes';
select public.expect_error($q$select public.decide('venue','{}','{"name":"New Hall"}')$q$,'Audit unavailable');
select public.expect_error($q$select public.decide('landmark','{}','{"name":"New Park","landmark_kind":"park"}')$q$,'Audit unavailable');
do $$begin if exists(select 1 from public.organizations) or (select count(*) from public.geo_places)<>1 or (select count(*) from public.venues)<>1
 or exists(select 1 from public.events where venue_id is not null or landmark_id is not null) or not exists(select 1 from public.event_quality_issues where status='open') then raise exception 'Failed approval left new records or review writes behind';end if;end$$;
set test.fail_audit='no';
select public.decide('venue','{}','{"name":"New Hall","category":"event-venue"}');
do $$begin if not exists(select 1 from public.events e join public.venues v on v.id=e.venue_id join public.organizations o on o.id=v.organization_id where v.name='New Hall' and o.status='draft') then raise exception 'New venue missing native organization identity';end if;end$$;
select public.reset_review();
select public.decide('landmark','{}','{"name":"New Park","landmark_kind":"park"}');
do $$begin if not exists(select 1 from public.events e join public.geo_places p on p.id=e.landmark_id join public.geo_landmark_profiles l on l.place_id=p.id where p.name='New Park' and p.city_id=e.city_id and l.needs_review and not p.seo_indexable) then raise exception 'New landmark lost parent or draft state';end if;end$$;
select public.reset_review();
set test.source_access='no';
select public.expect_error($q$select public.admin_review_match_event_location('review-case',public.id('case'),'2026-12-01','landmark',public.id('landmark'),'{}',null,public.id('case'),'fresh',array[public.id('finding')])$q$,'Case is unavailable');
set test.source_access='yes';
select public.expect_error($q$select public.admin_review_match_event_location('review-case',public.id('case'),'2026-12-01','landmark',public.id('landmark'),'{}',null,public.id('case'),'stale',array[public.id('finding')])$q$,'Case evidence changed');
select public.expect_error($q$select public.admin_review_match_event_location('review-case',public.id('case'),'2026-12-01','landmark',public.id('landmark'),'{}',null,public.id('case'),'fresh',array[public.id('wrong')])$q$,'all current findings');
update public.source_items set item=jsonb_set(item,'{meta,changed}','true');
select public.expect_error($q$select public.admin_review_match_event_location('review-case',public.id('case'),'2026-12-01','landmark',public.id('landmark'),'{}',null,public.id('case'),'fresh',array[public.id('finding')])$q$,'source finding changed');
select public.reset_review();
set role authenticated;
select public.admin_review_match_event_location('review-case',public.id('case'),'2026-12-01','landmark',public.id('landmark'),'{}',null,public.id('case'),'fresh',array[public.id('finding')]);
reset role;
do $$begin if exists(select 1 from public.admin_review_cases where active)
 or has_function_privilege('anon','public.admin_review_match_event_location(text,uuid,timestamptz,text,uuid,jsonb,jsonb,uuid,text,uuid[])','execute')
 or has_function_privilege('authenticated','api_private.review_event_location_draft(public.events,jsonb)','execute') then raise exception 'Case did not close or function grants expanded';end if;end$$;
"""

with tempfile.TemporaryDirectory(prefix='qg-event-location-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o', f'-k {tmp} -p 55499 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        command = [str(PG / 'psql'), '-X', '-h', tmp, '-p', '55499', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
        subprocess.run(command, input=SCHEMA, text=True, check=True, capture_output=True)
        # Emulate an in-flight reader and a short connection default. The
        # migration must set its own lock timeout in its own transaction.
        blocker = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        blocker.stdin.write("set application_name='event-location-migration-blocker';begin;lock table events in access share mode;select pg_sleep(2);commit;")
        blocker.stdin.close()
        for _ in range(40):
            ready = subprocess.run(command + ['-Atc', "select exists(select 1 from pg_locks l join pg_stat_activity a using(pid) where l.relation='public.events'::regclass and l.granted and a.application_name='event-location-migration-blocker')"], text=True, capture_output=True, check=True)
            if ready.stdout.strip() == 't':
                break
            time.sleep(0.025)
        else:
            raise RuntimeError('Fixture reader did not acquire its lock')
        result = subprocess.run(command, input="set lock_timeout='100ms';" + MIGRATION.read_text() + "do $$begin if current_setting('lock_timeout')<>'100ms' then raise exception 'Migration timeout leaked outside transaction';end if;end$$;" + CHECKS, text=True, capture_output=True)
        blocker.wait(timeout=5)
        if result.returncode:
            raise RuntimeError(result.stdout[-2000:] + result.stderr)
        print('PASS: migration-owned transaction and bounded reader lock wait; venue/landmark/outdoor matches, readonly draft search, inline creation, atomic rollback, duplicate/role/source/version guards, detector and linker exclusions')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'immediate', 'stop'], check=True, stdout=subprocess.DEVNULL)
