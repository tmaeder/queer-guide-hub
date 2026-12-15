#!/usr/bin/env python3
"""Exercise queue identity decisions, optional notes and stale-record guards locally."""
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991797351493_review_place_identity_inline.sql'
GUIDE_MIGRATION = ROOT / 'supabase/migrations/99991797353238_guide_review_optional_dates.sql'
EVENT_MIGRATION = ROOT / 'supabase/migrations/99991797362938_review_event_confirmation_persistence.sql'
REFERENCE_MIGRATION = ROOT / 'supabase/migrations/99991797363214_review_inline_identity_decisions.sql'
BUSINESS_LINK_MIGRATION = ROOT / 'supabase/migrations/99991797369467_review_business_link_choices.sql'
schema = r"""
create schema api_private; create schema auth;
create role anon; create role authenticated;
create type app_role as enum ('admin');
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function has_any_role_jwt(app_role[]) returns boolean language sql as $$select current_setting('test.admin',true)='yes'$$;
create function review_case_can_read(text) returns boolean language sql as $$select true$$;
create function review_case_sources_authorized(jsonb) returns boolean language sql as $$select current_setting('test.source',true)='yes'$$;
create table countries(id uuid primary key,name text,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,latitude numeric,longitude numeric,
 wikidata_qid text,official_website text,timezone text,updated_at timestamptz,shell_status text,
 duplicate_of_id uuid,field_provenance jsonb,description text,verified boolean default false);
create table venues(id uuid primary key,city_id uuid);
create table private_links(city_id uuid);
create table profiles(id uuid,user_id uuid);
insert into profiles values('00000000-0000-0000-0000-000000000099',auth.uid());
create table admin_review_cases(id uuid primary key,family text,required_role text,item jsonb,members jsonb,
 fingerprint text,active boolean,updated_at timestamptz,review_risk text);
create table review_queue(id uuid primary key,status text,resolved_by uuid,resolved_at timestamptz,details jsonb);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
create function api_private.resolve_business_brand_quality_findings(bigint[],p_action text,p_note text) returns jsonb language plpgsql as $$begin
 if p_action='waive' and nullif(btrim(coalesce(p_note,'')),'') is null then raise exception 'waiver note required' using errcode='22023'; end if;
 return jsonb_build_object('ok',true); end$$;
create function api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb) returns jsonb language plpgsql as $$
 declare c record; begin select current_setting('test.family') as family,'research'::text as stage into c;
 if c.stage='research' and not exists(select 1 where false) then raise exception 'Research incomplete';end if;
 if $6->>'expected_updated_at' is distinct from 'fresh' then raise exception 'Stale event';end if;
 return '{"ok":true}';end$$;
create function api_private.admin_review_action(text,uuid,p_action text,p_notes text,boolean,jsonb) returns jsonb language plpgsql as $$
begin
 if $1='general-review' then
  if nullif(trim(p_notes),'') is null then raise exception 'Add a review note explaining the outcome'; end if;
 elsif $1='cms-issues' then
  if nullif(trim(p_notes),'') is null then raise exception 'Add a review note explaining the outcome'; end if;
 elsif $1='feedback' then
  if p_action='reject' and nullif(trim(p_notes),'') is null then raise exception 'Add a reason for closing this feedback'; end if;
 elsif $1='tag-editorial' then
  if nullif(trim(p_notes),'') is null then raise exception 'Add a reason for retaining this tag as utility vocabulary'; end if;
 end if;
 return jsonb_build_object('ok',true,'notes',p_notes);
end $$;
create function api_private.decide_event_quality_issue(uuid,p_decision text,p_note text) returns jsonb language plpgsql as $$begin
 if p_decision='accepted' and nullif(btrim(coalesce(p_note,'')),'') is null then
    raise exception 'accepted dispositions require a note';
  end if;
 if p_decision='accepted' and current_setting('test.severity',true)='critical' then raise exception 'Critical issue must be repaired'; end if;
 return '{"ok":true}';end$$;
create function api_private.admin_review_city_context(p_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('id',c.id,'name',c.name,'country',co.name,'country_code',co.code,
 'classification',jsonb_build_object('status',case when c.verified then 'settlement' else 'unresolved' end),
 'geography',jsonb_build_object('status',case when c.verified then 'verified' else 'review' end,
 'checks',jsonb_build_object('identity_verified',c.verified,'coordinates_verified',c.verified,'country_match',c.verified)),
 'relationship_counts',jsonb_build_object('venues',(select count(*) from venues where city_id=c.id),
 'saved_and_private_links',(select count(*) from private_links where city_id=c.id)))
 from cities c left join countries co on co.id=c.country_id where c.id=p_id
$$;
create function geo_cms_verify(p_id uuid) returns jsonb language sql as $$select jsonb_build_object('verification_status',case when verified then 'verified' else 'review' end) from cities where id=p_id$$;
create function retry_admin_review_research(uuid) returns void language plpgsql as $$begin return;end$$;
create function archive_city_as_nonplace(p_id uuid,text,jsonb) returns jsonb language plpgsql as $$begin
 update cities set shell_status='ghost',updated_at=now() where id=p_id;return '{"ok":true}';end$$;
create function merge_cities(p_keep_id uuid,p_drop_id uuid,boolean) returns jsonb language plpgsql as $$begin
 update venues set city_id=p_keep_id where city_id=p_drop_id;
 update private_links set city_id=p_keep_id where city_id=p_drop_id;
 update cities set shell_status='merged',duplicate_of_id=p_keep_id,updated_at=now() where id=p_drop_id;
 return '{"ok":true}';end$$;
insert into countries values('00000000-0000-0000-0000-000000000010','Switzerland','CH'),('00000000-0000-0000-0000-000000000011','Germany','DE');
create function reset_case(verified boolean default false) returns void language plpgsql as $$begin
 truncate cities,venues,private_links,admin_review_cases,review_queue,admin_review_repairs,admin_review_decisions;
 insert into cities(id,name,country_id,latitude,longitude,timezone,updated_at,shell_status,field_provenance,verified)
 values('00000000-0000-0000-0000-000000000020','Placeholder','00000000-0000-0000-0000-000000000010',47.37,8.54,'Europe/Zurich','2026-12-01','placeholder','{}',verified),
 ('00000000-0000-0000-0000-000000000021','Canonical city','00000000-0000-0000-0000-000000000010',47.37,8.54,'Europe/Zurich','2026-12-01','real','{}',true);
 insert into admin_review_cases values('00000000-0000-0000-0000-000000000030','city_identity','admin',
 '{"entity_id":"00000000-0000-0000-0000-000000000020"}',
 '[{"id":"00000000-0000-0000-0000-000000000040","queue_type":"general-review","meta":{"review_type":"CITY_LIFECYCLE_UNRESOLVED"}}]',
 'fresh',true,now(),'routine');
 insert into review_queue values('00000000-0000-0000-0000-000000000040','pending',null,null,'{}');
end$$;
create function decide(outcome text,fields jsonb default '{}',note text default null,confirmed boolean default false) returns jsonb language plpgsql as $$
 begin return public.admin_review_city_identity('00000000-0000-0000-0000-000000000030','fresh','2026-12-01',outcome,fields,
 case when outcome='merge' then '00000000-0000-0000-0000-000000000021'::uuid else null end,'2026-12-01',note,confirmed);end
$$;
create function expect_error(command text,expected text) returns void language plpgsql as $$begin
 begin execute command;exception when others then
  if position(expected in sqlerrm)=0 then raise exception 'Wrong failure: %',sqlerrm;end if;return;end;
 raise exception 'Expected rejection: %',expected;
end$$;
set test.admin='yes';set test.source='yes';
"""
checks = r"""
select api_private.resolve_business_brand_quality_findings('{}','waive',null);
select api_private.admin_review_action('feedback',null,'reject',null,false,'{}');
select api_private.admin_review_action('tag-editorial',null,'reject',null,false,'{}');
set test.severity='high';
select api_private.decide_event_quality_issue(null,'accepted',null);
set test.severity='critical';
select expect_error($q$select api_private.decide_event_quality_issue(null,'accepted',null)$q$,'Critical issue must be repaired');
set test.family='venue';
select api_private.decide_admin_review_case(null,null,null,null,true,'{"expected_updated_at":"fresh"}');
select expect_error($q$select api_private.decide_admin_review_case(null,null,null,null,true,'{}')$q$,'Stale event');
set test.family='artwork';
select expect_error($q$select api_private.decide_admin_review_case(null,null,null,null,true,'{"expected_updated_at":"fresh"}')$q$,'Research incomplete');
do $$begin
 if api_private.admin_review_action('general-review',null,'approve',null,false,'{}')->>'ok'<>'true'
 or api_private.admin_review_action('cms-issues',null,'reject','',false,'{}')->>'ok'<>'true'
 or api_private.admin_review_action('general-review',null,'approve','Useful note',false,'{}')->>'notes'<>'Useful note' then raise exception 'Optional note regression';end if;
end$$;
select reset_case();
select expect_error($q$select decide('confirm')$q$,'must be verified');
select expect_error($q$select decide('archive')$q$,'Confirm the affected');
select expect_error($q$select decide('correct','{"name":""}')$q$,'name is required');
select expect_error($q$select decide('correct','{"latitude":91}')$q$,'outside valid bounds');
select expect_error($q$select decide('correct','{"timezone":"Invalid/Zone"}')$q$,'Timezone is invalid');
select expect_error($q$select decide('correct','{"wikidata_qid":"wrong"}')$q$,'Wikidata identifier');
select expect_error($q$select decide('correct','{"field_provenance":{}}')$q$,'Unsupported place correction');
select expect_error($q$select public.admin_review_city_identity('00000000-0000-0000-0000-000000000030','old','2026-12-01','correct')$q$,'evidence changed');
select expect_error($q$select public.admin_review_city_identity('00000000-0000-0000-0000-000000000030','fresh','2026-11-01','correct')$q$,'Place changed');
set test.admin='no';select expect_error($q$select decide('correct')$q$,'Administrator access required');set test.admin='yes';
set test.source='no';select expect_error($q$select decide('correct')$q$,'Place case unavailable');set test.source='yes';
do $$declare result jsonb;begin
 result:=decide('correct','{"name":"Corrected name","country":"CH","latitude":47.4,"longitude":8.6,"timezone":"Europe/Zurich"}','');
 if result->>'closed'<>'false' or not(select active from admin_review_cases) then raise exception 'Unverified correction incorrectly closed case';end if;
 if not exists(select 1 from cities where name='Corrected name' and latitude=47.4 and field_provenance#>>'{identity_review_input,actor_id}'=auth.uid()::text)
 or not exists(select 1 from admin_review_repairs where reason='human_city_identity_correct') then raise exception 'Correction or audit missing';end if;
end$$;
select reset_case(true);
select decide('confirm');
do $$begin
 if not exists(select 1 from cities where name='Placeholder' and shell_status='real') or (select active from admin_review_cases)
 or not exists(select 1 from review_queue where status='resolved' and resolved_by='00000000-0000-0000-0000-000000000099')
 or not exists(select 1 from admin_review_decisions where actor_id=auth.uid() and notes is null) then raise exception 'Verified confirmation failed';end if;
end$$;
select reset_case();
insert into private_links values('00000000-0000-0000-0000-000000000020');
select expect_error($q$select decide('archive','{}',null,true)$q$,'Move linked records');
insert into venues values('00000000-0000-0000-0000-000000000050','00000000-0000-0000-0000-000000000020');
update cities set country_id='00000000-0000-0000-0000-000000000011' where name='Canonical city';
select expect_error($q$select decide('merge','{}',null,true)$q$,'share a country');
update cities set country_id='00000000-0000-0000-0000-000000000010',updated_at='2026-12-02' where name='Canonical city';
select expect_error($q$select decide('merge','{}',null,true)$q$,'Target city changed');
update cities set updated_at='2026-12-01' where name='Canonical city';
select decide('merge','{}',null,true);
do $$begin
 if exists(select 1 from venues where city_id='00000000-0000-0000-0000-000000000020')
 or exists(select 1 from private_links where city_id='00000000-0000-0000-0000-000000000020')
 or not exists(select 1 from cities where name='Placeholder' and shell_status='merged') or (select active from admin_review_cases)
 then raise exception 'Related records or merge outcome incorrect';end if;
end$$;
select reset_case();select decide('archive','{}',null,true);
do $$begin
 if not exists(select 1 from cities where name='Placeholder' and shell_status='ghost') or (select active from admin_review_cases)
 then raise exception 'Unused placeholder archive failed';end if;
 if has_function_privilege('anon','public.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean)','execute')
 or has_function_privilege('authenticated','api_private.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean)','execute')
 then raise exception 'Decision access widened';end if;
end$$;
"""
guide_fixture = r"""
create table guides(id uuid primary key,status text,format text,intro_md text,selection_method text,last_verified_at timestamptz,
 starts_at timestamptz,ends_at timestamptz,criteria jsonb,meta jsonb,primary_entity_type text,published_at timestamptz,review_due_at timestamptz);
create table guide_picks(guide_id uuid,is_orphaned boolean,rationale_md text,source_urls text[],verified_at timestamptz,entity_type text,entity_id uuid,tier text);
create table cms_content_metadata(source_table text,source_id uuid,visibility_level text);
"""
guide_checks = r"""
create trigger guide_guard before insert or update on guides for each row execute function api_private.guide_publication_guard();
insert into guides(id,status,format,intro_md,criteria,meta,primary_entity_type) values
 ('00000000-0000-0000-0000-000000000070','draft','guide',repeat('Useful sourced introduction. ',5),'{}','{}','venue');
select expect_error($q$update guides set status='published'$q$,'at least one recommendation');
insert into venues values('00000000-0000-0000-0000-000000000080',null);
insert into guide_picks values('00000000-0000-0000-0000-000000000070',false,repeat('Supported recommendation. ',3),array['https://source.test'],null,'venue','00000000-0000-0000-0000-000000000080','top');
update guides set status='published';
do $$begin
 if not exists(select 1 from guides where selection_method is null and last_verified_at is null and review_due_at>now())
 then raise exception 'Optional guide fields blocked publication or immediate review loop';end if;
end$$;
update guides set status='review',last_verified_at=now()-interval '180 days';
update guide_picks set verified_at=now()-interval '180 days';
update guides set status='published';
select expect_error($q$update guides set last_verified_at=now()+interval '1 day'$q$,'future');
update guide_picks set source_urls=array['javascript:alert(1)'];
select expect_error($q$update guides set status='published'$q$,'valid primary sources');
update guide_picks set source_urls=array['https://source.test'],verified_at=now()+interval '1 day';
select expect_error($q$update guides set status='published'$q$,'future');
update guide_picks set verified_at=null;
insert into cms_content_metadata select 'guides',id,'private' from guides;
select expect_error($q$update guides set status='published'$q$,'visibility to public');
do $$begin
 if has_function_privilege('anon','api_private.guide_publication_guard()','execute') then raise exception 'Guide guard exposed';end if;
end$$;
"""
event_fixture = r"""
create table events(id uuid primary key,duplicate_of_id uuid,status text,start_date timestamptz,end_date timestamptz,
 website text,ticket_url text,liveness_status text,last_verified_at timestamptz,updated_at timestamptz);
create table event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text);
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_setting('test.admin',true)<>'yes' then raise exception 'Administrator access required';end if;end$$;
create function public.decide_event_quality_issue(p_id uuid,p_decision text,p_note text) returns void language plpgsql as $$begin
 perform api_private.decide_event_quality_issue(p_id,p_decision,p_note);
 update event_quality_issues set status=p_decision where id=p_id and status='open';end$$;
create or replace function api_private.admin_review_action(p_queue text,p_item_id uuid,p_action text,p_notes text,p_confirm boolean,p_payload jsonb)
returns jsonb language plpgsql as $$begin
 perform public.decide_event_quality_issue(p_item_id,case when p_action='approve' then 'resolved' else 'accepted' end,p_notes);
 return '{"ok":true}';end$$;
insert into events values('00000000-0000-0000-0000-000000000090',null,'active',now()+interval '1 day',null,
 'https://source.test/event',null,'unknown',null,'2026-12-01');
insert into event_quality_issues values
 ('00000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000090','LIVENESS_STALE','open'),
 ('00000000-0000-0000-0000-000000000092','00000000-0000-0000-0000-000000000090','DESCRIPTION_MISSING','open');
create function decide_liveness(p_stamp timestamptz,p_action text default 'approve') returns jsonb language sql as $$
 select api_private.admin_review_action('event-quality','00000000-0000-0000-0000-000000000091',p_action,null,true,jsonb_build_object('expected_updated_at',p_stamp))$$;
set test.severity='high';
"""
event_checks = r"""
select expect_error($q$select decide_liveness(null)$q$,'Event changed');
select expect_error($q$select decide_liveness('2026-11-01')$q$,'Event changed');
set test.admin='no';select expect_error($q$select decide_liveness('2026-12-01')$q$,'Administrator access required');set test.admin='yes';
select decide_liveness('2026-12-01');
do $$begin
 if exists(select 1 from events where liveness_status<>'live' or last_verified_at is null or last_verified_at<now()-interval '7 days')
 or not exists(select 1 from event_quality_issues where issue_code='LIVENESS_STALE' and status='resolved')
 or not exists(select 1 from admin_review_repairs where reason='human_event_liveness_confirmed' and next_value->>'actor_id'=auth.uid()::text)
 then raise exception 'Event confirmation did not persist verification and resolution';end if;
end$$;
update events set liveness_status='unknown',last_verified_at=null,updated_at='2026-12-01';
update event_quality_issues set status='open' where issue_code='LIVENESS_STALE';
select decide_liveness(null,'reject');
do $$begin if exists(select 1 from events where last_verified_at is not null) then raise exception 'Exception falsely verified event';end if;end$$;
update event_quality_issues set status='open' where issue_code='LIVENESS_STALE';
update events set website='javascript:alert(1)';
select expect_error($q$select decide_liveness('2026-12-01')$q$,'valid event source');
update events set website='https://source.test/event',status='cancelled';
select expect_error($q$select decide_liveness('2026-12-01')$q$,'upcoming active');
update events set status='active',start_date=now()-interval '1 day';
select expect_error($q$select decide_liveness('2026-12-01')$q$,'upcoming active');
select api_private.admin_review_action('event-quality','00000000-0000-0000-0000-000000000092','approve',null,true,'{}');
do $$begin
 if exists(select 1 from events where last_verified_at is not null or updated_at<>'2026-12-01'::timestamptz)
 then raise exception 'Unrelated decision changed event verification';end if;
 if has_function_privilege('authenticated','api_private.confirm_review_event_liveness(uuid,timestamptz)','execute')
 or has_function_privilege('anon','api_private.confirm_review_event_liveness(uuid,timestamptz)','execute') then raise exception 'Confirmation helper exposed';end if;
end$$;
"""
business_fixture = r"""
create role service_role;
create table organizations(id uuid primary key,name text,city_id uuid,country_id uuid,primary_venue_id uuid,roles text[] default array['venue'],
 duplicate_of_id uuid,updated_at timestamptz,claimed_by uuid,safety_gated boolean default false,status text default 'active',
 slug text,website text,address text,email text,phone text,description text,description_i18n jsonb default '{}',social jsonb default '{}');
alter table venues add column name text,add column organization_id uuid,add column duplicate_of_id uuid,
 add column address text,add column website text,add column safety_gated boolean default false,add column closed_at timestamptz;
alter table venues add column if not exists country_id uuid;
alter table venues add column updated_at timestamptz default '2026-12-01',add column status text default 'approved',
 add column seo_indexable boolean default true,add column claimed_by uuid,add column field_provenance jsonb default '{}';
create table hotels(id uuid,organization_id uuid);
create table marketplace_brands(id uuid,organization_id uuid);
create table marketplace_merchants(id uuid,organization_id uuid);
create table affiliate_partners(id uuid,organization_id uuid);
create table news_sources(id uuid,organization_id uuid);
create table org_slug_redirects(old_slug text primary key,organization_id uuid);
create table venue_merge_audit(id uuid default gen_random_uuid(),drop_id uuid,keep_id uuid,undone_at timestamptz,created_at timestamptz default now());
create table entity_merge_audit(id uuid default gen_random_uuid(),entity_type text,keep_id uuid,drop_id uuid,actor uuid,reparented jsonb,details jsonb,undone_at timestamptz);
create table entity_quality_findings(id bigint primary key,entity_type text,entity_id uuid,dimension text,state text,reason_code text,evidence jsonb,
 waived_at timestamptz,waived_by uuid,waiver_note text,checked_at timestamptz);
create or replace function api_private.resolve_business_brand_quality_findings(p_ids bigint[],p_action text,p_note text) returns jsonb language plpgsql as $$begin
 if not has_any_role_jwt(array['admin'::app_role])then raise exception 'unauthorized';end if;
 update entity_quality_findings set waived_at=now(),waived_by=auth.uid(),waiver_note=p_note where id=any(p_ids);
 return '{"ok":true}';end$$;
create function public.merge_entities(p_type text,p_keep_id uuid,p_drop_id uuid) returns jsonb language sql as $$
 select public._organization_merge_core(p_keep_id,p_drop_id,auth.uid())$$;
"""
business_core_source = (ROOT / 'supabase/migrations/29000101100000_merge_cores_record_moved_rows.sql').read_text()
business_core = re.search(r'CREATE OR REPLACE FUNCTION public\._organization_merge_core\(.*?end; \$function\$;', business_core_source, re.S).group()
gap_source = (ROOT / 'supabase/migrations/99991792121194_merge_gap_policy.sql').read_text()
gap_functions = gap_source.split('CREATE TRIGGER')[0]
gap_trigger = r"""
create trigger merge_gap_fields before insert or update of undone_at on entity_merge_audit
 for each row execute function public.merge_gap_audit_trigger();
"""
business_context_source = (ROOT / 'supabase/migrations/99991793933600_review_business_merge_context.sql').read_text()
business_context = re.search(r'create function api_private\.admin_review_business_merge_context\(.*?\$fn\$;', business_context_source, re.S).group()
reference_fixture = r"""
alter table cities add column seo_indexable boolean default false;
alter table cities add column slug text default 'tmp-fixture';
create table geo_places(id uuid primary key,place_type text);
create table geo_cms_verifications(place_id uuid primary key,status text,checks jsonb);
create function geo_cms_fingerprint(p_id uuid) returns text language sql stable set search_path=public as $$
 select md5(jsonb_build_array(c.name,c.country_id,c.latitude,c.longitude,c.wikidata_qid)::text) from cities c where c.id=p_id$$;
create function api_private.review_inactive_city_unlinked(uuid) returns boolean language sql as $$select false$$;
create view city_quality_profile as select c.id,
 case when (c.slug like 'tmp-%' or c.shell_status='placeholder') and c.shell_status not in ('ghost','merged') then 'unresolved_placeholder'
 when c.shell_status='ghost' then 'archived_non_place' when c.shell_status='merged' then 'merged_redirect'
 when c.seo_indexable then 'publishable_place' else 'internal_record' end as lifecycle_cohort
 from cities c left join countries co on co.id=c.country_id;
do $$begin execute 'create function public._city_quality_full_profile() returns setof city_quality_profile language sql stable set search_path=public as '
 ||quote_literal(pg_get_viewdef('city_quality_profile'::regclass,true));end$$;
create or replace function geo_cms_verify(p_id uuid) returns jsonb language plpgsql as $$begin
 insert into geo_cms_verifications values(p_id,'review',jsonb_build_object('country_match',current_setting('test.country',true)='yes','identity_verified',false))
 on conflict(place_id) do update set status=excluded.status,checks=excluded.checks;
 return(select jsonb_build_object('verification_status',status)from geo_cms_verifications where place_id=p_id);
end$$;
create or replace function api_private.admin_review_city_context(p_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('id',c.id,'name',c.name,'country',co.name,'country_code',co.code,
 'geography',jsonb_build_object('status',v.status,'checks',v.checks),
 'relationship_counts',jsonb_build_object('venues',(select count(*)from venues where city_id=c.id),
 'saved_and_private_links',(select count(*)from private_links where city_id=c.id)))
 from cities c left join countries co on co.id=c.country_id left join geo_cms_verifications v on v.place_id=c.id where c.id=p_id$$;
set test.country='yes';
"""
applicability_source = (ROOT / 'supabase/migrations/20261022180826_review_automatic_resolution.sql').read_text()
applicability_function = re.search(r'create function api_private\.review_geography_applicability\(\).*?end \$\$;', applicability_source, re.S).group()
reference_trigger = r"""
create trigger review_geography_applicability before insert or update on geo_cms_verifications
 for each row execute function api_private.review_geography_applicability();
"""
reference_checks = r"""
select reset_case();
insert into geo_places values('00000000-0000-0000-0000-000000000020','city');
insert into venues(id,city_id) values('00000000-0000-0000-0000-000000000050','00000000-0000-0000-0000-000000000020');
insert into private_links values('00000000-0000-0000-0000-000000000020');
select expect_error($q$select decide('reference')$q$,'Confirm the affected');
update cities set seo_indexable=true where name='Placeholder';
select expect_error($q$select decide('reference','{}',null,true)$q$,'Only unpublished');
update cities set seo_indexable=false where name='Placeholder';
set test.country='no';
select expect_error($q$select decide('reference','{}',null,true)$q$,'Correct the country');
set test.country='yes';
select decide('reference','{}',null,true);
do $$begin
 if (select active from admin_review_cases)
 or not exists(select 1 from cities where name='Placeholder' and seo_indexable=false and shell_status='placeholder'
  and field_provenance#>>'{city_place_audit,status}'='reference_only')
 or not exists(select 1 from venues where city_id='00000000-0000-0000-0000-000000000020')
 or not exists(select 1 from private_links where city_id='00000000-0000-0000-0000-000000000020')
 or not exists(select 1 from geo_cms_verifications where status='not_applicable' and checks->>'identity_verified'='false')
 or not exists(select 1 from city_quality_profile where id='00000000-0000-0000-0000-000000000020' and lifecycle_cohort='internal_record')
 or not exists(select 1 from _city_quality_full_profile() where id='00000000-0000-0000-0000-000000000020' and lifecycle_cohort='internal_record')
 or not exists(select 1 from admin_review_repairs where reason='human_city_identity_reference' and next_value#>>'{classification,status}'='reference_only')
 then raise exception 'Hidden reference lost links, audit, lifecycle or truthful geographic status';end if;
end$$;
set test.country='no';select geo_cms_verify('00000000-0000-0000-0000-000000000020');
do $$begin if exists(select 1 from geo_cms_verifications where status<>'review')then raise exception 'Reference hid a country conflict';end if;end$$;
set test.country='yes';
update cities set name='Changed identity' where name='Placeholder';
select geo_cms_verify('00000000-0000-0000-0000-000000000020');
do $$begin
 if exists(select 1 from geo_cms_verifications where status<>'review')
 or exists(select 1 from city_quality_profile where id='00000000-0000-0000-0000-000000000020' and lifecycle_cohort<>'unresolved_placeholder')
 then raise exception 'Reference decision survived an identity change';end if;
 if has_function_privilege('authenticated','api_private.review_hidden_reference_city(uuid)','execute')then raise exception 'Reference helper exposed';end if;
end$$;
select reset_case();
update cities set field_provenance=jsonb_build_object('city_place_audit',jsonb_build_object('status','reference_only',
 'fingerprint',geo_cms_fingerprint(id))) where name='Canonical city';
select expect_error($q$select decide('merge','{}',null,true)$q$,'cannot receive a city merge');
"""
business_checks = r"""
create function reset_business() returns void language plpgsql as $$begin
 perform reset_case();
 truncate organizations,entity_quality_findings,venue_merge_audit,entity_merge_audit,org_slug_redirects;
 truncate admin_review_cases,admin_review_repairs,admin_review_decisions;
 insert into organizations(id,name,city_id,country_id,primary_venue_id,updated_at,slug,website,description) values
 (md5('source')::uuid,'Earlier business','00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000010',md5('old-venue')::uuid,'2026-12-01','earlier-business','https://earlier.test/','Verified earlier description'),
 (md5('target')::uuid,'Surviving business','00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000010',md5('canonical-venue')::uuid,'2026-12-01','surviving-business','https://surviving.test/',null);
 insert into venues(id,name,organization_id,duplicate_of_id,city_id)values
 (md5('old-venue')::uuid,'Earlier venue',md5('source')::uuid,md5('canonical-venue')::uuid,'00000000-0000-0000-0000-000000000020'),
 (md5('canonical-venue')::uuid,'Surviving venue',md5('target')::uuid,null,'00000000-0000-0000-0000-000000000020');
 insert into venue_merge_audit(drop_id,keep_id)values(md5('old-venue')::uuid,md5('canonical-venue')::uuid);
 insert into entity_quality_findings values(101,'organization',md5('source')::uuid,'linkage','pending','linkage_unresolved','{"disposition":"linked"}',null,null,null,now()),
 (102,'organization',md5('source')::uuid,'contact','fail','contact_missing','{}',null,null,null,now());
 insert into admin_review_cases values(md5('business-case')::uuid,'business_link','admin',
 jsonb_build_object('entity_id',md5('source')::uuid,'entity_table','organizations'),
 jsonb_build_array(jsonb_build_object('queue_type','business-quality','meta',jsonb_build_object('finding_id',101,'evidence',jsonb_build_object('disposition','linked')))),
 'fresh',true,now(),'integrity');
end$$;
create function decide_business(outcome text,confirmed boolean default false,stamp timestamptz default '2026-12-01',source_url text default 'https://source.test/business') returns jsonb language sql as $$
 select public.admin_review_business_identity(md5('business-case')::uuid,'fresh',stamp,md5('target')::uuid,'2026-12-01',outcome,source_url,null,confirmed)$$;
select reset_business();
select expect_error($q$select decide_business('merge')$q$,'Confirm the business evidence');
select expect_error($q$select decide_business('merge',true,'2026-11-01')$q$,'Business changed');
select expect_error($q$select decide_business('separate',false,'2026-12-01','javascript:alert(1)')$q$,'valid source');
select expect_error($q$select public.admin_review_business_identity(md5('business-case')::uuid,'old','2026-12-01',md5('target')::uuid,'2026-12-01','separate','https://source.test/')$q$,'evidence changed');
set test.admin='no';select expect_error($q$select decide_business('separate')$q$,'Administrator access');set test.admin='yes';
set test.source='no';select expect_error($q$select decide_business('separate')$q$,'Business case unavailable');set test.source='yes';
update organizations set updated_at='2026-12-02'where name='Surviving business';
select expect_error($q$select decide_business('merge',true)$q$,'Surviving business changed');
update organizations set updated_at='2026-12-01',safety_gated=true where name='Surviving business';
select expect_error($q$select decide_business('merge',true)$q$,'Protected business');
update organizations set safety_gated=false where name='Surviving business';
update venue_merge_audit set undone_at=now();
select expect_error($q$select decide_business('merge',true)$q$,'Venue merge relationship changed');
update venue_merge_audit set undone_at=null;
update entity_quality_findings set evidence='{"changed":true}'where id=101;
select expect_error($q$select decide_business('merge',true)$q$,'Business finding changed');
update entity_quality_findings set evidence='{"disposition":"linked"}'where id=101;
update organizations set claimed_by=auth.uid()where name='Earlier business';
select expect_error($q$select decide_business('merge',true)$q$,'Reconcile claims');
update organizations set claimed_by=null where name='Earlier business';
insert into hotels values(md5('hotel')::uuid,md5('source')::uuid);
select expect_error($q$select decide_business('merge',true)$q$,'Related venues');
truncate hotels;
select decide_business('merge',true);
do $$begin
 if not exists(select 1 from organizations where id=md5('source')::uuid and duplicate_of_id=md5('target')::uuid)
 or not exists(select 1 from organizations where id=md5('target')::uuid and website='https://surviving.test/'and description='Verified earlier description')
 or exists(select 1 from venues where organization_id=md5('source')::uuid)
 or not exists(select 1 from entity_merge_audit where details#>>'{field_transfer,after,description}'='Verified earlier description')
 or not exists(select 1 from org_slug_redirects where old_slug='earlier-business'and organization_id=md5('target')::uuid)
 or exists(select 1 from admin_review_cases where active)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null and evidence#>>'{governance_resolution,source_url}'='https://source.test/business')
 or exists(select 1 from entity_quality_findings where id=102 and waived_at is not null)
 then raise exception 'Business merge lost native fields, redirects, links, audit or decision scope';end if;
end$$;
select reset_business();
select decide_business('separate');
select expect_error($q$select decide_business('separate')$q$,'Business case unavailable');
do $$begin
 if exists(select 1 from organizations where duplicate_of_id is not null)
 or not exists(select 1 from venues where organization_id=md5('source')::uuid)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null and evidence#>>'{governance_resolution,outcome}'='separate')
 or exists(select 1 from entity_quality_findings where id=102 and waived_at is not null)
 or not exists(select 1 from admin_review_repairs where reason='human_business_identity_separate')
 or has_function_privilege('anon','public.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean)','execute')
 or has_function_privilege('authenticated','api_private.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean)','execute')
 then raise exception 'Separate-business decision changed relationships or widened privileges';end if;
end$$;
"""
business_link_checks = r"""
create function reset_business_link() returns void language plpgsql as $$begin
 perform reset_business();
 update venues set organization_id=null where id=md5('canonical-venue')::uuid;
 delete from organizations where id=md5('target')::uuid;
 update venues set country_id='00000000-0000-0000-0000-000000000010';
end$$;
create function decide_business_link(outcome text,confirmed boolean default false,stamp timestamptz default '2026-12-01') returns jsonb language sql as $$
 select public.admin_review_business_identity(md5('business-case')::uuid,'fresh','2026-12-01',md5('canonical-venue')::uuid,stamp,outcome,'https://source.test/business',null,confirmed)$$;
select reset_business();
select expect_error($q$select decide_business_link('independent')$q$,'Compare both business profiles');
delete from venue_merge_audit;
update organizations set safety_gated=true where id=md5('target')::uuid;
select expect_error($q$select decide_business('separate',false,'2026-12-01','')$q$,'Confirm the protected business');
select expect_error($q$select decide_business('merge',true)$q$,'Protected business');
select decide_business('separate',true,'2026-12-01','');
do $$begin
 if not exists(select 1 from organizations where id=md5('target')::uuid and safety_gated=true and duplicate_of_id is null)
 or not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id=md5('old-venue')::uuid)
 or not exists(select 1 from venues where id=md5('canonical-venue')::uuid and organization_id=md5('target')::uuid)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null and evidence#>>'{governance_resolution,source_url}' is null)
 or exists(select 1 from entity_quality_findings where id=102 and waived_at is not null)
 or exists(select 1 from admin_review_cases where active) then raise exception 'Protected separate decision lost privacy, relationships or finding scope';end if;
end$$;
select reset_business();
delete from venue_merge_audit;
select decide_business('separate',false,'2026-12-01','');
select reset_business_link();
update admin_review_cases set review_risk='safety';
select expect_error($q$select decide_business_link('link_venue')$q$,'Confirm the business');
select expect_error($q$select decide_business_link('independent')$q$,'Confirm the business');
select reset_business_link();
set test.admin='no';select expect_error($q$select decide_business_link('independent')$q$,'Administrator access');set test.admin='yes';
set test.source='no';select expect_error($q$select decide_business_link('independent')$q$,'Business case unavailable');set test.source='yes';
select expect_error($q$select public.admin_review_business_identity(md5('business-case')::uuid,'old','2026-12-01',md5('canonical-venue')::uuid,'2026-12-01','independent','https://source.test/business',null,false)$q$,'Business evidence changed');
update venues set updated_at='2026-12-02' where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('independent')$q$,'Venue changed');
select expect_error($q$select decide_business_link('link_venue',true)$q$,'Venue changed');
select reset_business_link();
update venues set safety_gated=true where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('independent')$q$,'Confirm the protected business');
select expect_error($q$select decide_business_link('link_venue',true)$q$,'protected or inactive');
select decide_business_link('independent',true);
do $$begin
 if not exists(select 1 from venues where id=md5('canonical-venue')::uuid and safety_gated=true and organization_id is null)
 or not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id=md5('old-venue')::uuid)
 then raise exception 'Independent decision changed protected venue';end if;
end$$;
select reset_business_link();
update venues set claimed_by=auth.uid() where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'claimed or unpublished');
select reset_business_link();
update venues set field_provenance='{"organization_id":{"manual_hold":true}}' where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'protected, claimed');
select reset_business_link();
update venues set status='pending' where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'unpublished venue');
select reset_business_link();
update organizations set roles=array['publisher'] where id=md5('source')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'business role');
select reset_business_link();
update organizations set claimed_by=auth.uid() where id=md5('source')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'claimed or unpublished');
select reset_business_link();
insert into organizations(id,name,primary_venue_id) values(md5('other-business')::uuid,'Other linked business',md5('canonical-venue')::uuid);
select expect_error($q$select decide_business_link('link_venue',true)$q$,'already has another business profile');
select reset_business_link();
select expect_error($q$select public.admin_review_business_identity(md5('business-case')::uuid,'fresh','2026-12-01',md5('wrong-venue')::uuid,'2026-12-01','link_venue','https://source.test/business',null,true)$q$,'Venue relationship changed');
select expect_error($q$select public.admin_review_business_identity(md5('business-case')::uuid,'fresh','2026-12-01',md5('canonical-venue')::uuid,'2026-12-01','independent','javascript:invalid',null,false)$q$,'valid source');
update entity_quality_findings set evidence='{"changed":true}' where id=101;
select expect_error($q$select decide_business_link('independent')$q$,'Business finding changed');
select reset_business_link();
update venues set city_id=md5('different-city')::uuid where id=md5('canonical-venue')::uuid;
select expect_error($q$select decide_business_link('link_venue',true)$q$,'different city or country');
select decide_business_link('independent');
do $$begin
 if not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id=md5('old-venue')::uuid and duplicate_of_id is null)
 or not exists(select 1 from venues where id=md5('old-venue')::uuid and organization_id=md5('source')::uuid)
 or not exists(select 1 from venues where id=md5('canonical-venue')::uuid and organization_id is null)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null and evidence#>>'{governance_resolution,outcome}'='independent')
 or exists(select 1 from entity_quality_findings where id=102 and waived_at is not null)
 or exists(select 1 from admin_review_cases where active) then raise exception 'Independent decision changed relationships or scope';end if;
end$$;
select expect_error($q$select decide_business_link('independent')$q$,'Business case unavailable');
select reset_business_link();
update organizations set primary_venue_id=null where id=md5('source')::uuid;
update organizations set roles=array['publisher'] where id=md5('source')::uuid;
select public.admin_review_business_identity(md5('business-case')::uuid,'fresh','2026-12-01',null,null,'independent','https://source.test/business',null,false);
do $$begin
 if not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id is null)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null) then raise exception 'Standalone business cannot be reviewed';end if;
end$$;
select reset_business_link();
create function reject_fixture_venue_link() returns trigger language plpgsql as $$begin
 if current_setting('test.reject_link',true)='yes' then raise exception 'Injected link failure';end if;return new;end$$;
create trigger reject_fixture_venue_link before update of organization_id on venues for each row execute function reject_fixture_venue_link();
set test.reject_link='yes';select expect_error($q$select decide_business_link('link_venue',true)$q$,'Injected link failure');set test.reject_link='no';
do $$begin
 if exists(select 1 from entity_quality_findings where waived_at is not null)
 or not exists(select 1 from admin_review_cases where active)
 or not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id=md5('old-venue')::uuid)
 then raise exception 'Failed link did not roll back finding and relationship changes';end if;
end$$;
select decide_business_link('link_venue');
do $$begin
 if not exists(select 1 from organizations where id=md5('source')::uuid and primary_venue_id=md5('canonical-venue')::uuid and duplicate_of_id is null)
 or not exists(select 1 from venues where id=md5('canonical-venue')::uuid and organization_id=md5('source')::uuid)
 or not exists(select 1 from venues where id=md5('old-venue')::uuid and organization_id=md5('source')::uuid)
 or not exists(select 1 from entity_quality_findings where id=101 and waived_at is not null and evidence#>>'{governance_resolution,outcome}'='link_venue')
 or exists(select 1 from entity_quality_findings where id=102 and waived_at is not null)
 or exists(select 1 from admin_review_cases where active)
 or has_function_privilege('authenticated','api_private.admin_review_business_link_choice(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean)','execute')
 or has_function_privilege('anon','api_private.admin_review_business_link_choice(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean)','execute')
 then raise exception 'Venue-link decision lost relationships, audit scope or private permissions';end if;
end$$;
"""
with tempfile.TemporaryDirectory(prefix='qg-place-review-') as tmp:
    data = str(Path(tmp) / 'data')
    socket_dir = os.environ.get('PG_TEST_SOCKET_DIR', tmp)
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8', '--wal-segsize=1'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', data, '-l', str(Path(tmp)/'postgres.log'), '-o', f'-k {socket_dir} -p 55497 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        sql = MIGRATION.read_text()
        fixture = schema.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        guide_sql = GUIDE_MIGRATION.read_text()
        event_sql = EVENT_MIGRATION.read_text()
        event_schema = event_fixture.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        reference_schema = reference_fixture.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        reference_sql = REFERENCE_MIGRATION.read_text()
        business_schema = business_fixture.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        business_schema = business_schema.replace('create function public.merge_entities', business_core+'\ncreate function public.merge_entities')
        business_tests = business_checks.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        business_link_sql = BUSINESS_LINK_MIGRATION.read_text()
        business_link_tests = business_link_checks.replace('language sql as', 'language sql set search_path=public as').replace('language plpgsql as', 'language plpgsql set search_path=public as')
        result = subprocess.run([str(PG/'psql'), '-X', '-h', socket_dir, '-p', '55497', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=fixture+sql+sql+checks+guide_fixture+guide_sql+guide_sql+guide_checks+event_schema+event_sql+event_sql+event_checks+reference_schema+applicability_function+reference_trigger+business_schema+gap_functions+gap_trigger+business_context+reference_sql+reference_sql+reference_checks+business_tests+business_link_sql+business_link_sql+business_link_tests, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stdout[-2500:] + result.stderr)
        print('PASS: native business merge/separation, venue links and independent profiles; stale/role/source/claim/location guards and rollback; hidden references; event freshness; optional notes and guide dates; idempotence')
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', data, '-m', 'immediate', 'stop'], stdout=subprocess.DEVNULL)
