#!/usr/bin/env python3
"""Exercise real recovery claims/writers on an isolated PostgreSQL cluster."""
import os
import re
import subprocess
import tempfile
import time
import hashlib
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
M = ROOT / 'supabase/migrations'
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))


def function(filename, name):
    text = (M / filename).read_text()
    pattern = r'create(?: or replace)? function ' + re.escape(name) + r'\(.*?\bas\s+(\$\w*\$).*?\1\s*;'
    match = re.search(pattern, text, re.I | re.S)
    if not match:
        raise RuntimeError('Missing fixture function: ' + name)
    return match[0] + '\n'


schema = r"""
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema cron;
create function auth.uid()returns uuid language sql as $$select null::uuid$$;
create function api_private.assert_jev_internal()returns void language plpgsql as $$begin
 if current_setting('request.jwt.claims',true) is not null and current_setting('request.jwt.claims',true)<>''
 and current_setting('request.jwt.claims',true)::jsonb->>'role'<>'service_role' then raise insufficient_privilege;end if;
end$$;
create function public.city_canonical_key(text)returns text language sql immutable as $$select lower(regexp_replace($1,'[^a-zA-Z0-9]','','g'))$$;
create function public.haversine_m(numeric,numeric,numeric,numeric)returns numeric language sql immutable as $$select sqrt(power($1-$3,2)+power($2-$4,2))*111000$$;
create function public.logo_mark_denied(text)returns boolean language sql as $$select false$$;
create table public.admin_automations(slug text primary key,enabled boolean,action jsonb,updated_at timestamptz);
insert into public.admin_automations values
 ('logo_quality_repair',true,jsonb_build_object('jobname','logo-quality-repair','command',$cmd$select net.http_post(body:='{"table":"all","batch_size":4}'::jsonb);$cmd$),now()),
 ('event_description_editorial',true,jsonb_build_object('jobname','event_description_editorial','command',$cmd$select net.http_post(body:=jsonb_build_object('stage','editorial','batch_size',20));$cmd$),now());
create table cron.job(jobid bigint,jobname text,command text);
insert into cron.job values(1,'logo-quality-repair','old'),(2,'event_description_editorial','old');
create function cron.alter_job(bigint,command text)returns void language sql as $$update cron.job set command=$2 where jobid=$1$$;
create function public.admin_automation_effective_command(text,text)returns text language sql as $$select $2$$;
create table public.admin_review_cases(id uuid primary key,active boolean,item jsonb,fingerprint text);
create table public.admin_review_automation_jobs(case_id uuid,status text,fingerprint text,lease_expires_at timestamptz);
create table public.admin_review_research_jobs(case_id uuid,status text,lease_expires_at timestamptz);
create table api_private.review_source_verification_leases(case_id uuid primary key,fingerprint text,lease_token uuid,lease_expires_at timestamptz);
create function api_private.try_lock_review_case(uuid)returns boolean language sql as $$select pg_try_advisory_xact_lock(hashtextextended($1::text,5140))$$;
create function public.claim_jev_review_jobs(integer)returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
 select coalesce(jsonb_agg(c.item),'[]') into result from public.admin_review_cases c
 join public.admin_review_automation_jobs j on c.id=j.case_id where c.active and c.fingerprint = j.fingerprint;
 return result;end$$;
create table public.review_queue(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,
 status text default 'pending',details jsonb default '{}',resolved_by uuid,resolved_at timestamptz);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.logo_quality_jobs(entity_table text,entity_id uuid,entity_name text,expected_url text,expected_website text,
 status text default 'review',attempts integer default 1,lease uuid,updated_at timestamptz default now()-interval '2 days',
 checked_at timestamptz default now()-interval '2 days',candidate_url text,reason text default 'official_source_unverified: no_wordpress_media_declaration',
 evidence jsonb default '{}',primary key(entity_table,entity_id));
create table public.logo_quality_history(entity_table text,entity_id uuid,previous_url text,replacement_url text,previous_website text,outcome text,evidence jsonb);
create table public.countries(id uuid primary key,code text);insert into public.countries values(md5('US')::uuid,'US');
create table public.cities(id uuid primary key,name text);insert into public.cities values(md5('City')::uuid,'City');
create table public.venues(id uuid primary key,name text,logo_url text,website text,duplicate_of_id uuid,closed_at timestamptz,
 logo_fetched_at timestamptz,logo_on_ink boolean,city text,city_id uuid,country_id uuid,address text,latitude numeric,longitude numeric);
create table public.venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_url text,payload_hash text,payload jsonb,is_primary boolean,last_seen_at timestamptz);
create table public.events(id uuid primary key,title text,description text,content_language text,start_date timestamptz,
 duplicate_of_id uuid,data_source text,external_id text,country_id uuid,status text);
create table public.event_sources(id uuid primary key,event_id uuid,source_slug text,source_entity_id text,source_url text,payload_hash text,
 payload jsonb,is_primary boolean,last_seen_at timestamptz);
create table public.event_quality_issues(id uuid default gen_random_uuid(),event_id uuid,dimension text,issue_code text,detector text,severity text,
 evidence jsonb,evidence_hash text,last_seen_at timestamptz,status text default 'open',reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text);
create unique index event_issue_open on public.event_quality_issues(event_id,issue_code)where status='open';
create table api_private.event_description_jobs(event_id uuid primary key,state text,stage text,attempts integer default 0,
 issues text[],priority integer default 0,available_at timestamptz default now(),updated_at timestamptz default now());
create table api_private.event_description_backups(event_id uuid,source_hash text,original jsonb,cleaned jsonb,version text,primary key(event_id,source_hash));
"""
baseline = ''.join([
    function('99991794067507_share_review_case_leases.sql', 'api_private.try_claim_review_case'),
    function('20261127173852_logo_quality_merged_entity_guard.sql', 'public.logo_quality_finish'),
    function('20261127144217_logo_quality_review_evidence_and_refresh.sql', 'public.logo_quality_close_verified_review'),
    *[function('20261127072227_event_description_cleanup_and_prevention.sql', name) for name in [
        'api_private.sync_event_description_review', 'api_private.enqueue_event_description', 'public.apply_event_description_cleanup']],
]) + r"""
create trigger close_logo after update of status on public.logo_quality_jobs for each row execute function public.logo_quality_close_verified_review();
create trigger event_review after update of state on api_private.event_description_jobs for each row
 when(old.state is distinct from new.state)execute function api_private.sync_event_description_review();
create trigger event_enqueue after update of description on public.events for each row
 when(old.description is distinct from new.description)execute function api_private.enqueue_event_description();
create table security_before as select oid,proowner,proacl,proconfig,prosecdef from pg_proc where oid in
 ('public.logo_quality_finish(text,uuid,uuid,text,text,text,jsonb,boolean)'::regprocedure,
 'public.apply_event_description_cleanup(jsonb,text)'::regprocedure,'public.claim_jev_review_jobs(integer)'::regprocedure);
"""
seeds = r"""
create function test_logo(label text)returns uuid language plpgsql as $$declare id uuid:=md5(label)::uuid;begin
 insert into venues values(id,label,'https://old.example/logo.png','https://business.example/',null,null,null,false,'City',md5('City')::uuid,md5('US')::uuid,'1 Street',0,0);
 insert into logo_quality_jobs(entity_table,entity_id,entity_name,expected_url,expected_website)values('venues',id,label,'https://old.example/logo.png','https://business.example/');
 insert into admin_review_cases values(id,true,jsonb_build_object('id',id,'entity_id',id,'entity_table','venues','queue_type','general-review','meta',jsonb_build_object('review_type','logo_quality')),label);
 insert into review_queue(id,entity_type,entity_id,review_type)values(id,'venue',id,'logo_quality');
 insert into admin_review_automation_jobs values(id,'queued',label,null);return id;end$$;
select test_logo(x)from unnest(array['good-one','good-two','manual','human-logo','leased','exhausted'])x;
update review_queue set details='{"manual_hold":true}'where entity_id=md5('manual')::uuid;
insert into content_revisions values('venues',md5('human-logo')::uuid,'human',array['logo_url']);
insert into api_private.review_source_verification_leases values(md5('leased')::uuid,'leased',gen_random_uuid(),now()+interval '1 hour');
update logo_quality_jobs set attempts=3 where entity_id=md5('exhausted')::uuid;
update admin_automations set action=jsonb_set(action,'{source_repair_limit}','2')where slug='logo_quality_repair';
create temp table claimed as select * from logo_quality_claim_recovery('all',99);
insert into claimed select * from logo_quality_claim_recovery('all',99);
insert into claimed select * from logo_quality_claim_recovery('all',99);
do $$begin
 if(select count(*)from claimed)<>2 or exists(select 1 from claimed where entity_name not in('good-one','good-two'))then raise exception 'Claim bounds/holds/leases failed';end if;
 if exists(select 1 from logo_quality_claim_recovery('all',4))then raise exception 'Canary limit exceeded';end if;
 if exists(select 1 from review_queue where status<>'pending')then raise exception 'Claim closed cases';end if;
end$$;
insert into venue_sources values(md5('source')::uuid,md5('good-one')::uuid,'agendaq','https://www.agendaq.fr/guide/good-one',repeat('a',64),
 jsonb_build_object('normalized',jsonb_build_object('name','good-one','contacts',jsonb_build_object('website','https://new.example/'),
 'location',jsonb_build_object('city','City','country','US','address','1 Street','lat',0,'lng',0))),true,now());
do $$declare sources jsonb;r text;begin
 sources:=logo_quality_repair_sources('venues',md5('good-one')::uuid,(select lease from claimed where entity_name='good-one'));
 if jsonb_array_length(sources)<>1 then raise exception 'Qualified source missing';end if;
 update venue_sources set payload=jsonb_set(payload,'{normalized,location,country}','"DE"');
 if logo_quality_repair_sources('venues',md5('good-one')::uuid,(select lease from claimed where entity_name='good-one'))<>'[]'then raise exception 'Wrong-country source admitted';end if;
 update venue_sources set payload=jsonb_set(payload,'{normalized,location,country}','"US"');
 update venue_sources set source_url='https://untrusted.example/guide/good-one';
 if logo_quality_repair_sources('venues',md5('good-one')::uuid,(select lease from claimed where entity_name='good-one'))<>'[]'then raise exception 'Unbound source host admitted';end if;
 update venue_sources set source_url='https://www.agendaq.fr/guide/good-one';
 update review_queue set details='{"manual_hold":true}'where entity_id=md5('good-one')::uuid;
 r:=logo_quality_finish('venues',md5('good-one')::uuid,(select lease from claimed where entity_name='good-one'),'repaired',
 'https://img.queer.guide/logos/'||repeat('b',64)||'.png','verified_official_logo','{}');
 if r<>'human_hold' or(select logo_url from venues where id=md5('good-one')::uuid)<>'https://old.example/logo.png' then raise exception 'Concurrent human hold overwritten';end if;
 r:=logo_quality_finish('venues',md5('good-two')::uuid,(select lease from claimed where entity_name='good-two'),'repaired',
 'https://img.queer.guide/logos/'||repeat('b',64)||'.png','verified_official_logo','{"automatic":true}');
 if r<>'repaired' or not exists(select 1 from review_queue where entity_id=md5('good-two')::uuid and status='resolved')then raise exception 'Native repair did not close case';end if;
 if(select details->>'manual_hold'from review_queue where entity_id=md5('good-one')::uuid)<>'true'then raise exception 'Human hold lost';end if;
end$$;
select test_logo(x)from unnest(array['quarantine-good','quarantine-no-history','stale-recovery'])x;
update logo_quality_jobs set status='quarantined'where entity_name like 'quarantine-%';
update venues set logo_url=null where name like 'quarantine-%';
insert into logo_quality_history values('venues',md5('quarantine-good')::uuid,'https://old.example/logo.png',null,'https://business.example/','quarantined','{}');
update admin_automations set action=jsonb_set(action,'{source_repair_limit}','4')where slug='logo_quality_repair';
truncate claimed;insert into claimed select * from logo_quality_claim_recovery('all',4);
do $$declare r text;begin
 if(select count(*)from claimed)<>2 or exists(select 1 from claimed where entity_name='quarantine-no-history')then raise exception 'Quarantine provenance guard failed';end if;
 if(select expected_url from claimed where entity_name='quarantine-good')is not null then raise exception 'Quarantine expected URL not rebound';end if;
 r:=logo_quality_finish('venues',md5('quarantine-good')::uuid,(select lease from claimed where entity_name='quarantine-good'),'repaired',
 'https://img.queer.guide/logos/'||repeat('b',64)||'.png','verified_official_logo','{"automatic":true}');
 if r<>'repaired' or not exists(select 1 from review_queue where entity_id=md5('quarantine-good')::uuid and status='resolved')then raise exception 'Quarantine repair failed';end if;
 update venues set website='https://changed.example/'where id=md5('stale-recovery')::uuid;
 r:=logo_quality_finish('venues',md5('stale-recovery')::uuid,(select lease from claimed where entity_name='stale-recovery'),'repaired',
 'https://img.queer.guide/logos/'||repeat('b',64)||'.png','verified_official_logo','{"automatic":true}');
 if r<>'stale_input' or not exists(select 1 from review_queue where entity_id=md5('stale-recovery')::uuid and status='pending')then raise exception 'Stale repair falsely closed case';end if;
end$$;
select test_logo(x)from unnest(array['renamed-recovery','closed-recovery'])x;
update admin_automations set action=jsonb_set(action,'{source_repair_limit}','6')where slug='logo_quality_repair';
truncate claimed;insert into claimed select * from logo_quality_claim_recovery('all',4);
update venues set name='Changed name'where id=md5('renamed-recovery')::uuid;
update venues set closed_at=now()where id=md5('closed-recovery')::uuid;
do $$declare j record;r text;begin
 if(select count(*)from claimed)<>2 then raise exception 'Changed identity fixtures not claimed';end if;
 for j in select * from claimed loop
  r:=logo_quality_finish('venues',j.entity_id,j.lease,'repaired',
   'https://img.queer.guide/logos/'||repeat('b',64)||'.png','verified_official_logo','{"automatic":true}');
  if r<>'stale_input' or not exists(select 1 from review_queue where entity_id=j.entity_id and status='pending')then raise exception 'Changed identity falsely closed case';end if;
 end loop;
end$$;
create function test_event(label text)returns uuid language plpgsql as $$declare id uuid:=md5(label)::uuid;body text:=repeat('Public source event description 12 with contact https://example.org/entry. ',3);url text:='https://example.gaycities.com/events/123-'||label;begin
 insert into events values(id,label,body,'de','2026-11-30T12:00:00Z',null,'gaycities',label,md5('US')::uuid,'active');
 insert into event_sources values(id,id,'gaycities',label,url,repeat('c',64),jsonb_build_object('raw',jsonb_build_object('url',url,'jsonLd',jsonb_build_object('@type','Event','name',label,'description',body,'startDate','2026-11-30T12:00:00Z')),
 'normalized',jsonb_build_object('title',label,'sourceId',label,'start_date','2026-11-30T12:00:00Z','description',body,'metadata',jsonb_build_object('url',url),'location',jsonb_build_object('country','US'))),true,now());
 insert into api_private.event_description_jobs(event_id,state,stage,issues)values(id,'review','editorial',array['numeric_fact_changed']);
 insert into event_quality_issues(event_id,issue_code,evidence)values(id,'description_cleanup_review','{}');
 insert into admin_review_cases values(id,true,jsonb_build_object('id',id,'entity_id',id,'queue_type','event-quality','meta',jsonb_build_object('issue_code','description_cleanup_review')),label);
 return id;end$$;
select test_event(x)from unnest(array['event-good','event-manual','event-stale','event-edition'])x;
update event_quality_issues set evidence='{"manual_hold":true}'where event_id=md5('event-manual')::uuid;
update api_private.event_description_jobs set issues=array['edition_conflict']where event_id=md5('event-edition')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"2025-11-30T12:00:00Z"')where event_id=md5('event-stale')::uuid;
create temp table event_claim as select * from claim_event_description_review_repairs(100);
do $$declare e record;n integer;begin
 if(select count(*)from event_claim)<>1 or not exists(select 1 from event_claim where id=md5('event-good')::uuid)then raise exception 'Event identity/date/hold gates failed';end if;
 select * into e from event_claim;
 n:=apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',jsonb_build_object('title',e.title,'description',e.description,'content_language',e.content_language,'start_date',e.start_date),
 'description',e.description,'language','en','state','done','issues','[]'::jsonb)),'test-source-repair');
 if n<>1 or not exists(select 1 from event_quality_issues where event_id=e.id and status='resolved')then raise exception 'Event native closure failed';end if;
 if(select content_language from events where id=e.id)<>'en'then raise exception 'Event update missing';end if;
 if not exists(select 1 from api_private.event_description_backups where event_id=e.id and cleaned?'source_repair')then raise exception 'Source repair audit missing';end if;
 if(select evidence->>'manual_hold'from event_quality_issues where event_id=md5('event-manual')::uuid)<>'true'then raise exception 'Manual event evidence changed';end if;
end$$;
select test_event('event-concurrent-hold');
truncate event_claim;insert into event_claim select * from claim_event_description_review_repairs(1);
update event_quality_issues set evidence='{"manual_hold":true}'where event_id=md5('event-concurrent-hold')::uuid;
do $$declare e record;n integer;begin
 select * into e from event_claim;
 if e.id is distinct from md5('event-concurrent-hold')::uuid then raise exception 'Concurrent hold fixture not claimed';end if;
 n:=apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',jsonb_build_object('title',e.title,'description',e.description,'content_language',e.content_language,'start_date',e.start_date),
 'description',e.description,'language','en','state','done','issues','[]'::jsonb)),'test-source-repair');
 if n<>0 or(select content_language from events where id=e.id)<>'de'
 or not exists(select 1 from event_quality_issues where event_id=e.id and status='open'and evidence->>'manual_hold'='true')then raise exception 'Concurrent event hold overwritten';end if;
end$$;
select test_event('event-concurrent-source');
truncate event_claim;insert into event_claim select * from claim_event_description_review_repairs(1);
update event_sources set payload_hash=repeat('d',64)where event_id=md5('event-concurrent-source')::uuid;
do $$declare e record;n integer;begin
 select * into e from event_claim;
 if e.id is distinct from md5('event-concurrent-source')::uuid then raise exception 'Stale source fixture not claimed';end if;
 n:=apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',jsonb_build_object('title',e.title,'description',e.description,'content_language',e.content_language,'start_date',e.start_date),
 'description',e.description,'language','en','state','done','issues','[]'::jsonb)),'test-source-repair');
 if n<>0 or(select content_language from events where id=e.id)<>'de' then raise exception 'Changed source accepted';end if;
end$$;
select test_event('event-budget-retry');
truncate event_claim;insert into event_claim select * from claim_event_description_review_repairs(1);
delete from api_private.review_source_verification_leases where case_id=md5('event-budget-retry')::uuid;
update api_private.event_description_jobs set state='editorial',available_at=now(),attempts=0 where event_id=md5('event-budget-retry')::uuid;
update admin_automations set action=jsonb_set(action,'{source_repair_limit}',to_jsonb(((select count(*)from api_private.event_description_jobs where source_repair_attempted_at is not null)+(select count(*)from public.logo_quality_jobs where source_repair_attempted_at is not null))))where slug='event_description_editorial';
do $$begin
 if not exists(select 1 from claim_event_description_review_repairs(1)where id=md5('event-budget-retry')::uuid)then raise exception 'Canary cap starved an already reserved retry';end if;
end$$;
select test_event('event-beyond-shared-canary');
do $$begin
 if exists(select 1 from claim_event_description_review_repairs(1))then raise exception 'Shared logo/event canary limit exceeded';end if;
end$$;
select test_event('legacy-agendaq');
update events set data_source='agendaq'where id=md5('legacy-agendaq')::uuid;
update event_sources set source_slug='agendaq',source_url='https://www.agendaq.fr/fr/agenda/legacy-agendaq',
 payload=jsonb_build_object('raw',jsonb_build_object('name','legacy-agendaq','slug','legacy-agendaq','start','2026-11-30T12:00:00Z','description',payload#>>'{normalized,description}'),
 'normalized',((payload->'normalized')-'sourceId')||jsonb_build_object('metadata',jsonb_build_object('source_id','legacy-agendaq','url','https://www.agendaq.fr/fr/agenda/legacy-agendaq')))
 where event_id=md5('legacy-agendaq')::uuid;
do $$begin
 if review_captured_event_source(md5('legacy-agendaq')::uuid)is null then raise exception 'Legacy AgendaQ source missing';end if;
 update event_sources set payload=jsonb_set(payload,'{raw,slug}','"wrong-edition"')where event_id=md5('legacy-agendaq')::uuid;
 if review_captured_event_source(md5('legacy-agendaq')::uuid)is not null then raise exception 'Legacy source ID mismatch accepted';end if;
 update event_sources set payload=jsonb_set(jsonb_set(payload,'{raw,slug}','"legacy-agendaq"'),'{normalized,metadata,url}','"https://www.agendaq.fr/fr/agenda/other-event"'),source_url='https://www.agendaq.fr/fr/agenda/other-event'where event_id=md5('legacy-agendaq')::uuid;
 if review_captured_event_source(md5('legacy-agendaq')::uuid)is not null then raise exception 'Legacy source URL mismatch accepted';end if;
end$$;
do $$begin
 if exists(select 1 from security_before b join pg_proc p on p.oid=b.oid where row(b.proowner,b.proacl,b.proconfig,b.prosecdef)is distinct from row(p.proowner,p.proacl,p.proconfig,p.prosecdef))then raise exception 'Existing writer security changed';end if;
 if has_function_privilege('anon','public.logo_quality_claim_recovery(text,integer)','execute')or has_function_privilege('authenticated','public.claim_event_description_review_repairs(integer)','execute')then raise exception 'Public recovery access';end if;
 if not has_function_privilege('service_role','public.review_captured_event_source(uuid)','execute')then raise exception 'Service source access missing';end if;
 if exists(select 1 from cron.job where command not like '%''source_repair'',true%')then raise exception 'Schedule routing missing';end if;
end$$;
"""

# Regression: a successful cleanup must invalidate the scan's input version,
# and only exactly evidenced historical HTML cases are queued for reassessment.
quality_version_fixtures = r"""
alter table public.events add column updated_at timestamptz default '2026-12-01T00:00:00Z';
alter table public.events add column is_public boolean default true;
alter table public.events add column safety_gated boolean default false;
alter table public.events add column review_status text default 'approved';
alter table api_private.event_description_backups add column captured_at timestamptz default now();
create table public.event_quality_current(event_id uuid primary key,input_updated_at timestamptz,assessed_at timestamptz);
create table api_private.event_quality_cluster_rescan(event_id uuid primary key,queued_at timestamptz default now());
create function test_description_recheck(label text) returns uuid language plpgsql as $$
declare id uuid:=md5(label)::uuid; original jsonb;
begin
 insert into public.events(id,title,description,content_language,start_date,status)
 values(id,label,'Clean event description.','en','2026-12-15T12:00:00Z','active');
 insert into public.event_quality_current values(id,'2026-12-01T00:00:00Z','2026-12-02T00:00:00Z');
 insert into public.event_quality_issues(event_id,issue_code,detector,status,last_seen_at,evidence)
 values(id,'DESCRIPTION_HTML','event-quality-scan','open','2026-12-02T00:00:00Z','{}');
 original:=jsonb_build_object('title',label,'description','<p>Clean event description.</p>',
   'content_language','en','start_date','2026-12-15T12:00:00Z'::timestamptz);
 insert into api_private.event_description_backups(event_id,source_hash,original,cleaned,version,captured_at)
 values(id,md5(original::text),original,jsonb_build_object('description','Clean event description.','content_language','en'),'test','2026-12-03T00:00:00Z');
 return id;
end$$;
select test_description_recheck(x) from unnest(array[
 'quality-recheck-good','quality-recheck-hidden','quality-recheck-gated','quality-recheck-unconfirmed',
 'quality-recheck-hold','quality-recheck-reviewed','quality-recheck-missing-backup','quality-recheck-bad-hash',
 'quality-recheck-old-backup','quality-recheck-changed-text','quality-recheck-current-html',
 'quality-recheck-fresh-version','quality-recheck-duplicate','quality-recheck-queued']) x;
update public.events set is_public=false where id=md5('quality-recheck-hidden')::uuid;
update public.events set safety_gated=true where id=md5('quality-recheck-gated')::uuid;
update public.events set status='unconfirmed' where id=md5('quality-recheck-unconfirmed')::uuid;
update public.event_quality_issues set evidence='{"manual_hold":true}' where event_id=md5('quality-recheck-hold')::uuid;
update public.event_quality_issues set reviewed_at=now() where event_id=md5('quality-recheck-reviewed')::uuid;
delete from api_private.event_description_backups where event_id=md5('quality-recheck-missing-backup')::uuid;
update api_private.event_description_backups set source_hash=repeat('0',32) where event_id=md5('quality-recheck-bad-hash')::uuid;
update api_private.event_description_backups set captured_at='2026-12-01T00:00:00Z' where event_id=md5('quality-recheck-old-backup')::uuid;
update public.events set description='Different current text.' where id=md5('quality-recheck-changed-text')::uuid;
update public.events set description='<p>Clean event description.</p>' where id=md5('quality-recheck-current-html')::uuid;
update public.events set updated_at='2026-12-04T00:00:00Z' where id=md5('quality-recheck-fresh-version')::uuid;
update public.events set duplicate_of_id=md5('quality-recheck-good')::uuid where id=md5('quality-recheck-duplicate')::uuid;
insert into api_private.event_quality_cluster_rescan values(md5('quality-recheck-queued')::uuid,'2026-12-05T00:00:00Z');
"""
quality_version_assertions = r"""
do $$begin
 if (select count(*) from api_private.event_quality_cluster_rescan)<>2
   or not exists(select 1 from api_private.event_quality_cluster_rescan where event_id=md5('quality-recheck-good')::uuid)
   or not exists(select 1 from api_private.event_quality_cluster_rescan where event_id=md5('quality-recheck-queued')::uuid
     and queued_at='2026-12-05T00:00:00Z')
 then raise exception 'Historical HTML recheck evidence/visibility/hold guard failed';end if;
 if exists(select 1 from public.event_quality_issues where issue_code='DESCRIPTION_HTML' and status<>'open')
 then raise exception 'Migration directly changed review decisions';end if;
 if exists(select 1 from security_before b join pg_proc p on p.oid=b.oid
   where row(b.proowner,b.proacl,b.proconfig,b.prosecdef) is distinct from row(p.proowner,p.proacl,p.proconfig,p.prosecdef))
 then raise exception 'Version fix changed existing writer security';end if;
end$$;
insert into public.events(id,title,description,content_language,start_date,status,is_public)
 values(md5('quality-writer')::uuid,'Writer version test','<p>Plain description.</p>','en','2026-12-15T12:00:00Z','active',true);
insert into api_private.event_description_jobs(event_id,state,stage,issues)
 values(md5('quality-writer')::uuid,'working','pending',array[]::text[]);
do $$declare e public.events%rowtype; before_version timestamptz; after_version timestamptz; n integer; expected jsonb;
begin
 select * into e from public.events where id=md5('quality-writer')::uuid;
 before_version:=e.updated_at;
 expected:=jsonb_build_object('title',e.title,'description',e.description,'content_language',e.content_language,'start_date',e.start_date);
 n:=public.apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',expected,
  'description','Plain description.','language','en','state','done','issues','[]'::jsonb)),'quality-version-test');
 select * into e from public.events where id=e.id;
 after_version:=e.updated_at;
 if n<>1 or e.description<>'Plain description.' or after_version<=before_version or not e.is_public or e.status<>'active'
 then raise exception 'Changed cleanup failed to advance input version';end if;
 if not exists(select 1 from api_private.event_description_backups where event_id=e.id and original->>'description'='<p>Plain description.</p>')
 then raise exception 'Cleanup backup missing';end if;
 -- stale snapshots and no-op patches must not bump the version.
 n:=public.apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',expected,
  'description','Different stale description.','language','en','state','done','issues','[]'::jsonb)),'quality-version-test');
 if n<>0 or (select updated_at from public.events where id=e.id)<>after_version then raise exception 'Stale patch changed version';end if;
 expected:=jsonb_build_object('title',e.title,'description',e.description,'content_language',e.content_language,'start_date',e.start_date);
 n:=public.apply_event_description_cleanup(jsonb_build_array(jsonb_build_object('id',e.id,'expected',expected,
  'description',e.description,'language','en','state','done','issues','[]'::jsonb)),'quality-version-test');
 if n<>1 or (select updated_at from public.events where id=e.id)<>after_version then raise exception 'No-op patch changed version';end if;
end$$;
"""
quality_version_patch = next(M.glob('*_event_description_cleanup_quality_version.sql')).read_text()

patch = next(M.glob('*_review_source_repair_flow.sql')).read_text() + next(M.glob('*_review_recovery_claim_bounds.sql')).read_text()
with tempfile.TemporaryDirectory(prefix='qg-source-repairs-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o', f'-k {tmp} -p 55496 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG / 'psql'), '-X', '-h', tmp, '-p', '55496', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=schema + baseline + 'begin;' + patch + seeds + quality_version_fixtures + quality_version_patch + quality_version_assertions + 'commit;', text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        psql = [str(PG / 'psql'), '-XqAt', '-h', tmp, '-p', '55496', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
        def query(sql):
            answer = subprocess.run(psql, input=sql, text=True, capture_output=True, check=True)
            return answer.stdout.strip()
        labels = ['catalog-lock-a', 'catalog-lock-b', 'catalog-lock-c', 'catalog-lock-d']
        labels.sort(key=lambda label: hashlib.md5(str(uuid.UUID(hashlib.md5(label.encode()).hexdigest())).encode()).hexdigest())
        query("update admin_review_cases set active=false; update admin_automations set action=jsonb_set(action,'{source_repair_limit}','100')where slug='logo_quality_repair';" + ''.join("select test_logo('" + label + "');" for label in labels))
        locked = ','.join("md5('" + label + "')::uuid" for label in labels[:3])
        holder = subprocess.Popen(psql + ['-c', 'begin;select id from venues where id in(' + locked + ')for update;select pg_sleep(15);rollback;'],
                                  env={**os.environ, 'PGAPPNAME': 'review-repair-lock-fixture'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if query("select exists(select 1 from pg_stat_activity where application_name='review-repair-lock-fixture'and wait_event='PgSleep');") == 't':
                    break
                time.sleep(0.02)
            else:
                raise RuntimeError('Concurrent catalog lock fixture did not start')
            if query("set statement_timeout='2s';select count(*)from logo_quality_claim_recovery('all',1);") != '1':
                raise RuntimeError('Busy catalog rows blocked the bounded claim')
            if query("select count(*)from logo_quality_jobs where entity_id in(" + locked + ")and(source_repair_attempted_at is not null or reason<>'official_source_unverified: no_wordpress_media_declaration');") != '0':
                raise RuntimeError('Skipped catalog rows were changed')
        finally:
            holder.terminate()
            holder.wait(timeout=5)
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: bounded recovery, source identity/date checks, human holds, native closures, backups, leases, grants and writer security')
