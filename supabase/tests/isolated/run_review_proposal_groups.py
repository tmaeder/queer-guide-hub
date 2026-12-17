#!/usr/bin/env python3
"""Test global groups/decisions in PostgreSQL; set POSTGREST_BIN for real HTTP read-budget checks."""
import os
import json
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991797422424_review_grouped_proposals.sql'
CONCURRENCY_MIGRATION = ROOT / 'supabase/migrations/99991797426638_review_group_concurrency.sql'
PAGING_MIGRATION = ROOT / 'supabase/migrations/99991797442291_review_group_paging.sql'
BUDGET_MIGRATION = ROOT / 'supabase/migrations/99991797454232_review_grouped_read_budgets.sql'
KEY_MIGRATION = ROOT / 'supabase/migrations/99991797490730_review_grouped_read_keys.sql'
FAST_PAGE_MIGRATION = ROOT / 'supabase/migrations/99991797490755_review_grouped_page_projection.sql'
GROUPED_SNAPSHOT_MIGRATION = ROOT / 'supabase/migrations/99991797505921_review_grouped_snapshot_overlay.sql'
INDEXED_LANDING_MIGRATION = ROOT / 'supabase/migrations/99991797509989_review_indexed_grouped_landing.sql'
LANDING_HYDRATION_MIGRATION = ROOT / 'supabase/migrations/99991797527883_review_grouped_landing_hydration.sql'
OVERLAY_LIVENESS_MIGRATION = ROOT / 'supabase/migrations/99991797550001_review_indexed_overlay_liveness.sql'
SCHEMA = r"""
create schema api_private;create schema auth;
create role anon;create role authenticated;create role service_role;
create type public.app_role as enum('admin','moderator','editor');
create function public.id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function auth.uid() returns uuid language sql stable as $$select public.id('reviewer')$$;
create function public.has_role_jwt(app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create function public.has_any_role_jwt(app_role[]) returns boolean language sql stable as $$select current_setting('test.role',true)=any($1::text[])$$;
create function api_private.is_admin(uuid) returns boolean language sql stable as $$select public.has_role_jwt('admin')$$;
create table public.organizations(id uuid primary key,name text,status text);
create table public.cities(id uuid primary key,name text);
create table public.countries(id uuid primary key,name text);
create table public.personalities(id uuid primary key,name text);
create table public.hotels(id uuid primary key,name text);
create table public.queer_villages(id uuid primary key,name text);
create table public.news_articles(id uuid primary key,title text);
create table public.marketplace_listings(id uuid primary key,title text);
create table public.events(id uuid primary key,title text,description text,tags text[],title_i18n jsonb,description_i18n jsonb,updated_at timestamptz);
create table public.venues(id uuid primary key,name text,description text,tags text[],description_i18n jsonb,updated_at timestamptz);
create table public.unified_tags(id uuid primary key,name text,status text,merged_into_id uuid,entity_kind text);
create table public.tag_suggestions(id uuid primary key,entity_id uuid,entity_type text,tag_id uuid,suggested_tag_name text,status text,created_at timestamptz,metadata jsonb);
create table public.ai_suggestions(id uuid primary key,suggestion_type text,entity_type text,entity_id uuid,locale text,proposed_value jsonb,current_value jsonb,status text,review_notes text,
 reviewer_id uuid,approved_at timestamptz,applied_at timestamptz,rejected_at timestamptz,expires_at timestamptz,created_at timestamptz,updated_at timestamptz);
create table public.entity_review_queue(id uuid primary key,entity_type text,entity_id uuid,field text,proposed_value jsonb,status text,created_at timestamptz);
create table public.event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text,created_at timestamptz);
create table public.admin_review_sources(queue_key text primary key,view_name text,active boolean default true,min_role text);
create function public.admin_review_authorized_source_keys() returns text[] language sql stable as $$
 select coalesce(array_agg(queue_key),'{}') from public.admin_review_sources where active and
 (public.has_role_jwt('admin') or min_role=current_setting('test.role',true))$$;
create view public.test_tags as
 select id,'tags'::text queue_type,'events'::text content_type,suggested_tag_name title,''::text subtitle,status,0.9::numeric confidence_score,created_at,
 entity_id,entity_type entity_table,jsonb_build_object('tag_id',tag_id) meta from public.tag_suggestions where status='pending';
create view public.test_ai as
 select id,case when entity_type='unified_tags' then 'tag-enrichment' else 'ai-suggestions' end queue_type,entity_type content_type,'Translation'::text title,''::text subtitle,status,0.9::numeric confidence_score,created_at,
 entity_id,entity_type entity_table,jsonb_build_object('suggestion_type',suggestion_type,'locale',locale,'field',proposed_value->>'field',
 'proposed_value',case when suggestion_type='translation' then proposed_value->'value' else proposed_value end,'current_value',current_value,'review_notes',review_notes) meta
 from public.ai_suggestions where status in('pending','approved') and applied_at is null and (expires_at is null or expires_at>now() or status='approved');
create view public.test_fields as
 select id,'quality-other'::text queue_type,entity_type content_type,'Correction'::text title,''::text subtitle,status,0.9::numeric confidence_score,created_at,
 entity_id,entity_type entity_table,jsonb_build_object('field',field,'proposed_value',proposed_value) meta from public.entity_review_queue where status='open';
create view public.test_findings as
 select id,'event-quality'::text queue_type,'events'::text content_type,'Event finding'::text title,''::text subtitle,status,0.9::numeric confidence_score,created_at,
 event_id entity_id,'events'::text entity_table,jsonb_build_object('issue_code',issue_code) meta from public.event_quality_issues where status='open';
create view public.test_items as select * from public.test_tags union all select * from public.test_ai union all select * from public.test_fields union all select * from public.test_findings;
insert into public.admin_review_sources values('tags','test_tags',true,'moderator'),('ai-suggestions','test_ai',true,'admin'),
 ('tag-enrichment','test_ai',true,'admin'),('quality-other','test_fields',true,'admin'),('event-quality','test_findings',true,'admin');
create function public.admin_review_item(text,uuid) returns jsonb language sql stable as $$
 select to_jsonb(t)||jsonb_build_object('risk','routine','source_label',t.queue_type)
 from public.test_items t where queue_type=$1 and id=$2 and queue_type=any(public.admin_review_authorized_source_keys())$$;
create table public.admin_review_cases(id uuid primary key,case_key text,family text,stage text,required_role text,item jsonb,members jsonb,fingerprint text,active boolean,
 created_at timestamptz,updated_at timestamptz,research_status text,attempts integer,last_attempt_at timestamptz,next_attempt_at timestamptz,outcome jsonb,work_stage text,
 source_keys text[],member_count integer,read_risk text,read_confidence numeric,read_escalated boolean);
create view public.admin_review_case_worklist as select * from public.admin_review_cases where active;
create table public.admin_automations(slug text,enabled boolean);
create table public.admin_review_recommendations(queue_type text,item_id text,recommendation text,reason text,evidence jsonb,payload jsonb);
create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function public.get_admin_review_summary() returns jsonb language sql stable as $$
 select jsonb_build_object('sources',coalesce(jsonb_agg(jsonb_build_object('key',queue_key)),'[]'::jsonb))
 from unnest(public.admin_review_authorized_source_keys()) as queue_key$$;
create function api_private.review_member_search_text(jsonb) returns text language sql immutable as $$select lower($1::text)$$;
create function api_private.admin_review_needs_human(text[],jsonb,text,text,boolean) returns boolean language sql immutable as $$select $5 or $3='safety'$$;
create function api_private.admin_review_human_reason(text[],jsonb,text,text,boolean) returns text language sql immutable as $$select case when $5 then 'machine_failed' end$$;
create function api_private.get_admin_review_work_summary() returns jsonb language sql stable security definer as $$
 select jsonb_build_object('case_total',count(*)) from public.admin_review_case_worklist$$;
create function public.reconcile_admin_review_cases(text,uuid[]) returns integer language plpgsql as $$begin
 if cardinality($2)>100 then raise exception 'At most 100';end if;
 update public.admin_review_cases set active=false where family='record' and item->>'queue_type'=$1 and (item->>'id')::uuid=any($2)
 and public.admin_review_item($1,(item->>'id')::uuid) is null;return 1;end$$;
-- These native boundaries have their own source-policy tests. Here they enforce
-- refusal/audit failures so the new batch must roll every prior member back.
create function public.admin_review_action(text,uuid,text,text,boolean,jsonb) returns jsonb language plpgsql as $$begin
 if current_setting('test.noop_member',true)=$2::text then return '{"ok":true}';end if;
 if current_setting('test.fail_member',true)=$2::text then raise exception 'Native source refused';end if;
 if $1='tags' then
  if $3='approve' and not public.has_role_jwt('admin') then raise exception 'Native tag approval requires admin';end if;
  if $3='approve' then
   update public.events e set tags=coalesce(tags,'{}')||t.name from public.tag_suggestions s join public.unified_tags t on t.id=s.tag_id where s.id=$2 and e.id=s.entity_id;
  end if;
  update public.tag_suggestions set status=case when $3='approve' then 'approved' else 'rejected' end where id=$2;
 elsif $1='quality-other' then
  if $3='approve' then update public.events e set description=s.proposed_value#>>'{}' from public.entity_review_queue s where s.id=$2 and e.id=s.entity_id;end if;
  update public.entity_review_queue set status=case when $3='approve' then 'approved' else 'rejected' end where id=$2;
 elsif $1='event-quality' then
  if $3='reject' and $6->>'critical'='true' then raise exception 'Critical issue cannot be accepted';end if;
  update public.event_quality_issues set status='resolved' where id=$2;
 end if;
 insert into public.admin_review_decisions values($1,$2,auth.uid(),$3,$4);
 return '{"ok":true}';end$$;
create function public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text) returns jsonb language sql as $$select '{"ok":false}'::jsonb$$;
create function public.fail_audit() returns trigger language plpgsql as $$begin
 if current_setting('test.fail_audit',true)='yes' then raise exception 'Audit failed';end if;return new;end$$;
create trigger fail_audit before insert on public.admin_review_decisions for each row execute function public.fail_audit();
create function public.expect_error(command text,expected text) returns void language plpgsql as $$begin
 begin execute command;exception when others then if position(expected in sqlerrm)=0 then raise exception 'Wrong failure: %',sqlerrm;end if;return;end;
 raise exception 'Expected rejection: %',expected;end$$;
create function public.refresh_cases() returns void language plpgsql as $$begin
 truncate public.admin_review_cases;
 insert into public.admin_review_cases
 select public.id(queue_type||':'||id),queue_type||':'||id,'record','ready',case when queue_type='tags' then 'moderator' else 'admin' end,
 public.admin_review_item(queue_type,id),jsonb_build_array(public.admin_review_item(queue_type,id)),'cached',true,created_at,now(),
 null,0,null,null,null,'ready',array[queue_type],1,'routine',confidence_score,true from public.test_items;
end$$;
create function public.reset_groups() returns void language plpgsql as $$begin
 truncate public.tag_suggestions,public.ai_suggestions,public.entity_review_queue,public.event_quality_issues,public.admin_review_cases,public.admin_review_decisions,public.admin_review_repairs;
 update public.events set description='Original',tags='{}',title_i18n='{}',description_i18n='{}';
 insert into public.tag_suggestions values(public.id('a'),public.id('event'),'events',public.id('tag-a'),'Dance','pending','2026-01-01','{}'),
 (public.id('b'),public.id('event'),'event',public.id('tag-b'),'Community','pending','2026-02-01','{}');
 perform public.refresh_cases();end$$;
insert into public.events values(public.id('event'),'Berlin Pride','Original','{}','{}','{}',now()),(public.id('other'),'Other event','Original','{}','{}','{}',now());
insert into public.unified_tags values(public.id('tag-a'),'Dance','active',null,'concept'),(public.id('tag-b'),'Community','active',null,'concept');
"""
# Snapshot of the existing read contract: grouping must preserve its global
# filters, search and pagination rather than group the 50 hydrated browser rows.
WORKLIST = r"""CREATE OR REPLACE FUNCTION api_private.get_admin_review_worklist(p_queue_types text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_scope text DEFAULT 'ready'::text, p_sort text DEFAULT 'priority'::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
 v_summary jsonb := public.get_admin_review_summary();
 v_sources text[] := public.admin_review_authorized_source_keys();

 v_result jsonb;
 v_size integer := greatest(1,least(100,coalesce(p_per_page,50)));
 v_page integer := greatest(1,least(21474836,coalesce(p_page,1)));
BEGIN
 IF p_scope NOT IN ('ready','research','blocked','human') OR p_sort NOT IN ('priority','age','confidence') THEN
  RAISE EXCEPTION 'Invalid case filter';
 END IF;
 WITH search_candidates AS MATERIALIZED (
  SELECT c.id FROM public.admin_review_cases c
  WHERE char_length(btrim(p_search))>=3 AND c.active
   AND api_private.review_member_search_text(c.members) LIKE '%'||replace(replace(replace(lower(btrim(p_search)),E'\\',E'\\\\'),'%',E'\\%'),'_',E'\\_')||'%' ESCAPE E'\\'
   -- The indexed document may match across members; retain exact legacy matching.
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.members) m WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0)
 ), authorized AS MATERIALIZED (
  SELECT c.id,c.work_stage,c.created_at,c.updated_at,
   c.member_count,
   CASE WHEN p_sort='priority' AND c.read_risk='safety' THEN 1 ELSE 0 END AS safety_order,
   CASE WHEN p_sort='confidence' THEN c.read_confidence END AS confidence_order,
   c.source_keys,
   api_private.admin_review_needs_human(c.source_keys,c.item,c.read_risk,c.work_stage,c.read_escalated) AS needs_human
  FROM public.admin_review_case_worklist c WHERE c.source_keys <@ v_sources
 ), filtered AS MATERIALIZED (
  SELECT a.id,a.created_at,a.safety_order,a.confidence_order FROM authorized a
  -- Filter lightweight keys first; only selected cases need their member payload.
  WHERE (CASE WHEN p_scope='human' THEN a.needs_human ELSE a.work_stage=p_scope END)
   AND (p_queue_types IS NULL OR a.source_keys && p_queue_types)
   AND CASE
    WHEN nullif(btrim(p_search),'') IS NULL THEN true
    WHEN char_length(btrim(p_search))>=3 THEN a.id IN (SELECT id FROM search_candidates)
    ELSE EXISTS (
     SELECT 1 FROM public.admin_review_cases source
     WHERE source.id=a.id AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(source.members) m WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0
     )
    )
   END
 ), paged AS MATERIALIZED (
  SELECT * FROM filtered ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id
  LIMIT v_size OFFSET (v_page-1)*v_size
 ), hydrated AS (
  SELECT c.*,p.safety_order,p.confidence_order FROM paged p
  CROSS JOIN LATERAL (
   -- Keep the primary-key lookup correlated with the already limited IDs.
   -- OFFSET 0 prevents flattening it back into a full active-case hash scan.
   SELECT * FROM public.admin_review_case_worklist c WHERE c.id=p.id OFFSET 0
  ) c
 )
 SELECT jsonb_build_object(
  'worklist_available',EXISTS(SELECT 1 FROM public.admin_review_cases),
  'ready_total',(SELECT count(*) FROM authorized WHERE work_stage='ready'),
  'research_total',(SELECT count(*) FROM authorized WHERE work_stage='research'),
  'blocked_total',(SELECT count(*) FROM authorized WHERE work_stage='blocked'),
  'human_total',(SELECT count(*) FROM authorized WHERE needs_human),
  'case_total',(SELECT count(*) FROM authorized),
  'grouped_rows',(SELECT coalesce(sum(member_count),0) FROM authorized),
  'worklist_as_of',(SELECT max(updated_at) FROM authorized),
  'research_enabled',(SELECT enabled FROM public.admin_automations WHERE slug='review_research'),
  'total',(SELECT count(*) FROM filtered),
  'page',v_page,'per_page',v_size,'updated_at',now(),
  'items',coalesce((SELECT jsonb_agg(item||jsonb_build_object(
   'id',CASE WHEN family='record' THEN item->>'id' ELSE id::text END,
   'queue_type',CASE WHEN family='record' THEN item->>'queue_type' ELSE 'review-case' END,
   'can_reopen',family='record' AND coalesce((item->>'can_reopen')::boolean,false),
   'research_recommendation',(SELECT jsonb_build_object('recommendation',r.recommendation,'reason',r.reason,'evidence',r.evidence,'payload',r.payload) FROM public.admin_review_recommendations r WHERE r.queue_type=(CASE WHEN family='record' THEN item->>'queue_type' ELSE 'review-case' END) AND r.item_id=(CASE WHEN family='record' THEN item->>'id' ELSE id::text END)),
   'human_reason',api_private.admin_review_human_reason(source_keys,item,read_risk,work_stage,read_escalated),
   'created_at',created_at,
   'overdue',coalesce((item->>'sla_hours')::int IS NOT NULL AND created_at<now()-make_interval(hours=>(item->>'sla_hours')::int),false),
   'title',CASE WHEN family='artwork' THEN 'Shared artwork · '||jsonb_array_length(members)||' findings' ELSE item->>'title' END,
   'meta',coalesce(item->'meta','{}'::jsonb)||jsonb_build_object(
    'review_case',jsonb_build_object('id',id,'family',family,'stage',work_stage,'fingerprint',fingerprint,
     'member_count',jsonb_array_length(members),'research_status',research_status,'attempts',attempts,
     'last_attempt_at',last_attempt_at,'next_attempt_at',next_attempt_at,'outcome',outcome),
    'original_queue_type',item->>'queue_type','original_item_id',item->>'id')
   ) ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id)
   FROM hydrated),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_summary||v_result;
END $function$
"""
CHECKS = r"""
set test.role='admin';set test.fail_member='';set test.fail_audit='no';
create function public.group_id(kind text,locale text default null) returns uuid language sql as $$
 select id from api_private.admin_review_grouped_worklist where item#>>'{meta,review_group,kind}'=$1 and item->>'entity_id'=public.id('event')::text and ($2 is null or item#>>'{meta,review_group,locale}'=$2) limit 1$$;
create function public.decide_group(kind text,selected text[],action text default 'approve',payload jsonb default '{}',reviewed jsonb default '{}') returns jsonb language sql as $$
 select public.decide_admin_review_group(public.group_id($1),public.get_admin_review_group_details(public.group_id($1))->>'fingerprint',$2,$3,$4,$5)$$;
select public.reset_groups();
do $$declare page jsonb;begin
 page:=public.get_admin_review_grouped_worklist(null,null,'human','age',1,1);
 if page->>'total'<>'1' or page#>>'{items,0,queue_type}'<>'review-group'
 or page#>>'{items,0,meta,review_case,member_count}'<>'2' or page#>>'{items,0,title}'<>'Berlin Pride'
 then raise exception 'Grouping not global or identity missing: %',page;end if;
 if (public.get_admin_review_grouped_worklist(null,'Berlin','human','age',1,1))->>'total'<>'1'
 or (public.get_admin_review_grouped_worklist(null,'Pr','human','age',1,1))->>'total'<>'1'
 or (public.get_admin_review_grouped_worklist(array['quality-other'],null,'human','age',1,1))->>'total'<>'0'
 then raise exception 'Search/filter changed';end if;
 if (select count(*) from public.admin_review_cases)<>2 then raise exception 'Automation cases grouped';end if;
 if (api_private.get_admin_review_worklist(null,null,'human','age',1,50))->>'total'<>'2'
 then raise exception 'Original machine worklist changed';end if;
 if jsonb_array_length(public.get_admin_review_group_for_item('tags',public.id('a'))->'members')<>2
 then raise exception 'Old bookmark did not open whole group';end if;
end$$;
select public.decide_group('tags',array['tags:'||public.id('a')]);
do $$begin
 if not exists(select 1 from public.tag_suggestions where id=public.id('a') and status='approved')
 or not exists(select 1 from public.tag_suggestions where id=public.id('b') and status='rejected')
 or (select tags from public.events where id=public.id('event'))<>array['Dance']
 or exists(select 1 from public.admin_review_cases where active) then raise exception 'Selected/rejected tags not atomic';end if;end$$;
select public.reset_groups();
begin;
delete from public.events where id=public.id('event');
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('a')])$q$,'Content is no longer available');
rollback;
select set_config('test.fail_member',public.id('b')::text,false);
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('a'),'tags:'||public.id('b')])$q$,'Native source refused');
do $$begin if exists(select 1 from public.tag_suggestions where status<>'pending') or exists(select 1 from public.admin_review_decisions) then raise exception 'Partial batch committed';end if;end$$;
set test.fail_member='';
select set_config('test.noop_member',public.id('b')::text,false);
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('a'),'tags:'||public.id('b')])$q$,'source decision is still pending');
do $$begin if exists(select 1 from public.tag_suggestions where status<>'pending') or exists(select 1 from public.admin_review_decisions) then raise exception 'Silent source refusal left a partial batch';end if;end$$;
set test.noop_member='';
set test.fail_audit='yes';
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('a')])$q$,'Audit failed');
set test.fail_audit='no';
create temporary table stale as select public.group_id('tags') id,public.get_admin_review_group_details(public.group_id('tags'))->>'fingerprint' fp;
update public.events set updated_at=now()+interval '1 minute' where id=public.id('event');
do $$begin if (select fp from stale) is distinct from public.get_admin_review_group_details(public.group_id('tags'))->>'fingerprint'
 then raise exception 'Timestamp-only update invalidated reviewed content';end if;end$$;
update public.events set title='Changed Pride' where id=public.id('event');
select public.expect_error($q$select public.decide_admin_review_group(id,fp,array['tags:'||public.id('a')],'approve') from stale$q$,'Suggestions or content changed');
update public.events set title='Berlin Pride' where id=public.id('event');
update public.unified_tags set name='Renamed' where id=public.id('tag-a');
select public.expect_error($q$select public.decide_admin_review_group(id,fp,array['tags:'||public.id('a')],'approve') from stale$q$,'Suggestions or content changed');
select public.reset_groups();
insert into public.tag_suggestions values(public.id('other-item'),public.id('other'),'events',public.id('tag-a'),'Dance','pending',now(),'{}');
select public.refresh_cases();
do $$begin if (public.get_admin_review_grouped_worklist(null,null,'human','age',1,1))->>'total'<>'2'
 or jsonb_array_length(public.get_admin_review_group_details(public.group_id('tags'))->'members')<>2
 then raise exception 'Different content mixed';end if;end$$;
select public.reset_groups();
truncate stale;
insert into stale select public.group_id('tags'),public.get_admin_review_group_details(public.group_id('tags'))->>'fingerprint';
insert into public.tag_suggestions values(public.id('unseen'),public.id('event'),'events',public.id('tag-a'),'Dance','pending',now(),'{}');
select public.expect_error($q$select public.decide_admin_review_group(id,fp,array['tags:'||public.id('a')],'approve') from stale$q$,'Suggestions or content changed');
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('foreign')])$q$,'Selection does not belong');
set test.role='editor';
select public.expect_error($q$select public.decide_admin_review_group(id,fp,'{}','reject') from stale$q$,'no longer pending');
do $$begin if public.get_admin_review_group_details((select id from stale)) is not null then raise exception 'Unauthorized group visible';end if;end$$;
set test.role='admin';
select public.reset_groups();
set test.role='moderator';
insert into public.organizations values(public.id('private-org'),'Private draft business','draft');
do $$begin if api_private.review_proposal_group_title(jsonb_build_object('table','organizations','entity_id',public.id('private-org')),'Tag suggestion')<>'Tag suggestion'
 then raise exception 'Private organization title exposed';end if;end$$;
select public.expect_error($q$select public.decide_group('tags',array['tags:'||public.id('a')])$q$,'Native tag approval requires admin');
select public.decide_group('tags','{}','reject');
do $$begin if exists(select 1 from public.tag_suggestions where status<>'rejected') then raise exception 'Moderator rejection regressed';end if;end$$;
set test.role='admin';
select public.reset_groups();
insert into public.tag_suggestions select public.id('bulk-'||n),public.id('event'),'events',public.id('tag-a'),'Dance','pending',now(),'{}' from generate_series(1,110) n;
select public.refresh_cases();
select public.decide_group('tags','{}','reject');
do $$begin if exists(select 1 from public.admin_review_cases where active) then raise exception 'Large group reconciliation incomplete';end if;end$$;
select public.reset_groups();
truncate public.tag_suggestions;
insert into public.entity_review_queue values(public.id('field-a'),'events',public.id('event'),'description','"Version A"','open',now()),
 (public.id('field-b'),'events',public.id('event'),'description','"Version B"','open',now());
select public.refresh_cases();
select public.expect_error($q$select public.decide_group('fields',array['quality-other:'||public.id('field-a'),'quality-other:'||public.id('field-b')])$q$,'Choose one proposed value');
select public.decide_group('fields',array['quality-other:'||public.id('field-b')]);
do $$begin if (select description from public.events where id=public.id('event'))<>'Version B'
 or not exists(select 1 from public.entity_review_queue where id=public.id('field-a') and status='rejected') then raise exception 'Conflict choice not applied';end if;end$$;
insert into public.ai_suggestions(id,suggestion_type,entity_type,entity_id,locale,proposed_value,current_value,status,created_at,updated_at) values
 (public.id('translation-title'),'translation','events',public.id('event'),'de','{"field":"title","value":"Berliner Pride"}','{"value":"Berlin Pride"}','pending',now(),now()),
 (public.id('translation-description'),'translation','events',public.id('event'),'de','{"field":"description","value":"Musik &amp; Tanz"}','{"value":"Version B"}','pending',now(),now()),
 (public.id('translation-other-language'),'translation','events',public.id('event'),'fr','{"field":"title","value":"Fierté"}','{"value":"Berlin Pride"}','pending',now(),now());
select public.refresh_cases();
do $$begin if (select count(*) from api_private.admin_review_grouped_worklist where item#>>'{meta,review_group,kind}'='translations')<>2
 then raise exception 'Languages mixed';end if;end$$;
create temporary table german_snapshot as select public.get_admin_review_group_details(public.group_id('translations','de'))->>'fingerprint' fp;
select public.merge_i18n_translation('events',public.id('event'),'title','fr','Fierté existante');
do $$begin if (select fp from german_snapshot) is distinct from public.get_admin_review_group_details(public.group_id('translations','de'))->>'fingerprint'
 then raise exception 'Another locale invalidated the German review';end if;end$$;
select public.decide_admin_review_group(public.group_id('translations','de'),
 public.get_admin_review_group_details(public.group_id('translations','de'))->>'fingerprint',
 array['ai-suggestions:'||public.id('translation-title'),'ai-suggestions:'||public.id('translation-description')],'approve','{}',
 jsonb_build_object('ai-suggestions:'||public.id('translation-description'),'Musik & Tanz'));
do $$begin if (select title_i18n->>'de' from public.events where id=public.id('event'))<>'Berliner Pride'
 or (select description_i18n->>'de' from public.events where id=public.id('event'))<>'Musik & Tanz'
 or (select title_i18n->>'fr' from public.events where id=public.id('event'))<>'Fierté existante'
 or not exists(select 1 from public.ai_suggestions where id=public.id('translation-other-language') and status='pending')
 or (select count(*) from public.admin_review_repairs where reason='review_group_translation:v1')<>2 then raise exception 'Translation batch failed';end if;end$$;
insert into public.event_quality_issues values(public.id('finding-a'),public.id('event'),'DESCRIPTION_TEST','open',now()),
 (public.id('finding-b'),public.id('event'),'DESCRIPTION_TEST','open',now()),(public.id('finding-c'),public.id('event'),'OTHER','open',now());
select public.refresh_cases();
do $$begin if (select member_count from api_private.admin_review_grouped_worklist where id=public.group_id('findings'))<>2 then raise exception 'Different causes bundled';end if;end$$;
select public.expect_error($q$select public.decide_group('findings','{}','reject','{"critical":true}')$q$,'Critical issue cannot be accepted');
do $$begin if exists(select 1 from public.event_quality_issues where status<>'open') then raise exception 'Finding guards bypassed';end if;end$$;
select public.decide_group('findings',array['event-quality:'||public.id('finding-a'),'event-quality:'||public.id('finding-b')]);
do $$begin if not exists(select 1 from public.event_quality_issues where id=public.id('finding-c') and status='open')
 or has_function_privilege('anon','public.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)','execute')
 or has_function_privilege('authenticated','api_private.review_proposal_group_spec(jsonb)','execute')
 then raise exception 'Unrelated finding or helper privileges changed';end if;end$$;
"""
SNAPSHOT_BEFORE = r"""
set test.role='admin';
select public.reset_groups();
insert into public.admin_review_cases
 select public.id('passthrough-'||family_name),case_key,family_name,stage,required_role,
  '{}'::jsonb,members,fingerprint,active,created_at,updated_at,research_status,attempts,
  last_attempt_at,next_attempt_at,outcome,work_stage,source_keys,member_count,read_risk,read_confidence,read_escalated
 from public.admin_review_cases cross join (values('record'),('artwork'),('venue_link')) kinds(family_name)
 where id=public.id('tags:'||public.id('a'));
create temporary table before_snapshot as
 select jsonb_agg(to_jsonb(w) order by id) rows from api_private.admin_review_grouped_worklist w;
"""
SNAPSHOT_AFTER = r"""
do $$begin
 if (select rows from before_snapshot) is distinct from
  (select jsonb_agg(to_jsonb(w) order by id) from api_private.admin_review_grouped_worklist w) then
  raise exception 'Grouped snapshot changed case rows';
 end if;
end$$;
"""
SNAPSHOT_CHECKS = r"""
select public.reset_groups();
insert into public.events
 select public.id('page-event-'||n),'Page event '||n,'Original','{}','{}','{}',now()
 from generate_series(1,80) n;
insert into public.tag_suggestions
 select public.id('page-tag-'||n||'-'||tag),public.id('page-event-'||n),'events',
 public.id('tag-'||tag),'Dance','pending',now(),'{}'
 from generate_series(1,80) n cross join (values('a'),('b')) tags(tag);
select public.refresh_cases();
create sequence public.group_spec_calls;
do $$begin
 execute replace(pg_get_functiondef('api_private.review_proposal_group_spec(jsonb)'::regprocedure),
  'api_private.review_proposal_group_spec(', 'api_private.unmeasured_group_spec(');
end$$;
create or replace function api_private.review_proposal_group_spec(p_item jsonb)
returns jsonb language plpgsql volatile set search_path='' as $$begin
 perform nextval('public.group_spec_calls');
 return api_private.unmeasured_group_spec(p_item);
end$$;
do $$declare result jsonb; search text; calls bigint;begin
 foreach search in array array[null::text,'Pa','Page event','no-match'] loop
  perform setval('public.group_spec_calls',1,false);
  result:=public.get_admin_review_grouped_worklist(null,search,'human','age',1,50);
  select last_value into calls from public.group_spec_calls;
  if calls<>(select count(*) from public.admin_review_cases where active) then
   raise exception 'Grouping repeated across page rows/search: % calls for search %',calls,search;
  end if;
  if search is null and (result->>'total'<>'81' or jsonb_array_length(result->'items')<>50) then
   raise exception 'Snapshot changed page totals: %',result;
  end if;
  if search='no-match' and result->>'total'<>'0' then raise exception 'Search filter lost';end if;
 end loop;
end$$;
"""
PAGING_BEFORE = r"""
create temporary table before_policy as
 select s.status,n.attempts,o.outcome,api_private.review_job_needs_input(s.status,n.attempts,o.outcome) expected
 from unnest(array['blocked','queued','completed',null]) s(status)
 cross join unnest(array[null,0,2,3,4]) n(attempts)
 cross join(select jsonb_build_object('reason',r) outcome from unnest(array[
  'source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
  'conflicting_identity','protected_review','mandatory_human_publication_review',
  'private_consent_or_moderation','visual_evidence_requires_human_review','city_lifecycle_requires_human_review','unknown',null]) r
  union all select null::jsonb) o;
create temporary table before_paging(role_name text,search text,scope text,sort text,page integer,result jsonb);
do $$declare v_role text;begin
 foreach v_role in array array['admin','moderator','editor'] loop
  perform set_config('test.role',v_role,false);
  insert into before_paging
  select v_role,search,scope,sort,page,
   public.get_admin_review_grouped_worklist(null,search,scope,sort,page,1)-'updated_at'
  from unnest(array[null::text,'Pr','Berlin','Dance','%_','no-match']) search
  cross join unnest(array['human','ready']) scope
  cross join unnest(array['priority','age','confidence']) sort
  cross join generate_series(1,2) page;
 end loop;
 perform set_config('test.role','admin',false);
end$$;
"""
PAGING_CHECKS = r"""
do $$begin
 if exists(select 1 from before_policy where expected is distinct from api_private.review_job_needs_input(status,attempts,outcome))
 then raise exception 'Human escalation policy changed';end if;
 if has_function_privilege('authenticated','api_private.review_job_needs_input(text,integer,jsonb)','execute')
 or not has_function_privilege('service_role','api_private.review_job_needs_input(text,integer,jsonb)','execute')
 then raise exception 'Escalation helper privileges changed';end if;
end$$;
do $$declare expected record;begin
 for expected in select * from before_paging loop
  perform set_config('test.role',expected.role_name,false);
  if expected.result is distinct from
   public.get_admin_review_grouped_worklist(null,expected.search,expected.scope,expected.sort,expected.page,1)-'updated_at'
  then raise exception 'Paging/search changed for %, %, %, %, %',
   expected.role_name,expected.search,expected.scope,expected.sort,expected.page;end if;
 end loop;
 perform set_config('test.role','admin',false);
end$$;
do $$declare table_name text;display_column text;target_id uuid;spec jsonb;begin
 foreach table_name in array array['events','venues','organizations','cities','countries','personalities',
  'hotels','queer_villages','news_articles','marketplace_listings','unified_tags'] loop
  display_column:=case when table_name in('events','news_articles','marketplace_listings') then 'title' else 'name' end;
  target_id:=public.id('lookup-'||table_name);
  execute format('insert into public.%I(id,%I) values($1,$2)',table_name,display_column)
   using target_id,'Lookup '||table_name||' %_';
  spec:=jsonb_build_object('table',table_name,'entity_id',target_id);
  if api_private.review_proposal_group_title(spec,'fallback')<>'Lookup '||table_name||' %_'
   or api_private.review_proposal_group_title(spec||jsonb_build_object('entity_id',public.id('missing')),'fallback')<>'fallback'
  then raise exception 'Content identity lookup changed for %',table_name;end if;
 end loop;
 if api_private.review_proposal_group_title(null,'fallback')<>'fallback' then raise exception 'Native title changed';end if;
end$$;
select public.reset_groups();
insert into public.tag_suggestions values
 (public.id('secret-tag'),public.id('lookup-organizations'),'organizations',public.id('tag-a'),'Dance','pending',now(),'{}');
select public.refresh_cases();
set test.role='moderator';
do $$begin
 if api_private.review_proposal_group_title(jsonb_build_object('table','organizations','entity_id',public.id('lookup-organizations')),'fallback')<>'fallback'
 or (public.get_admin_review_grouped_worklist(null,'Lookup organizations','human','age',1,50))->>'total'<>'0'
 then raise exception 'Inactive organization title leaked';end if;
end$$;
set test.role='admin';
do $$begin
 if (public.get_admin_review_grouped_worklist(null,'Lookup organizations','human','age',1,50))->>'total'<>'1'
 or (public.get_admin_review_grouped_worklist(null,'%_','human','age',1,50))->>'total'<>'1'
 or (public.get_admin_review_grouped_worklist(null,'Loo','human','age',1,50))->>'total'<>'1'
 then raise exception 'Title search or literal wildcard matching changed';end if;
end$$;
set test.role='moderator';
update public.organizations set status='active';
do $$begin
 if (public.get_admin_review_grouped_worklist(null,'Lookup organizations','human','age',1,50))->>'total'<>'1'
 then raise exception 'Active organization title hidden';end if;
end$$;
set test.role='admin';
"""
BUDGET_BEFORE = r"""
create temp table budget_before_functions as
 select oid,to_jsonb(p)-'proconfig' definition,proconfig from pg_proc p
 where pronamespace in('public'::regnamespace,'api_private'::regnamespace);
create temp table budget_before_roles as select oid,rolconfig from pg_roles;
create temp table budget_before_settings as select current_setting('statement_timeout') statement_timeout,current_setting('lock_timeout') lock_timeout;
"""
BUDGET_CHECKS = r"""
do $$begin
 if exists(select 1 from budget_before_functions b join pg_proc p using(oid)
  where b.definition is distinct from to_jsonb(p)-'proconfig'
   or b.proconfig is distinct from case when p.oid in(
    'public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure,
    'public.get_admin_review_grouped_summary()'::regprocedure)
    then array_remove(p.proconfig,'statement_timeout=1500ms') else p.proconfig end)
 then raise exception 'Read budget changed a function body, ACL, owner or unrelated setting';end if;
 if (select count(*) from pg_proc where oid in(
  'public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure,
  'public.get_admin_review_grouped_summary()'::regprocedure)
  and 'statement_timeout=1500ms'=any(proconfig))<>2
 then raise exception 'Grouped public RPC budget missing';end if;
 if exists(select 1 from budget_before_roles b join pg_roles r using(oid) where b.rolconfig is distinct from r.rolconfig)
  or exists(select 1 from budget_before_settings where statement_timeout<>current_setting('statement_timeout') or lock_timeout<>current_setting('lock_timeout'))
 then raise exception 'Read budget leaked into role or session settings';end if;
end$$;
"""

def check_http_read_budgets(command, directory):
    """POSTGREST_BIN enables the real HTTP cancellation regression, not just SQL metadata checks."""
    binary = os.environ.get('POSTGREST_BIN')
    if not binary:
        print('HTTP budget check not run: set POSTGREST_BIN to a PostgREST executable')
        return

    def sql(query):
        result = subprocess.run(command + ['-qAt'], input=query, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        return result.stdout.strip()

    signatures = "array['public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)','public.get_admin_review_grouped_summary()']"
    sql(r"""
    -- Remove the sequence counter used by the earlier grouping-pass assertion.
    do $$begin
     execute replace(pg_get_functiondef('api_private.unmeasured_group_spec(jsonb)'::regprocedure),
      'api_private.unmeasured_group_spec(', 'api_private.review_proposal_group_spec(');
    end$$;
    set test.role='admin';
    select public.reset_groups();
    create role review_budget_authenticator login noinherit;
    grant authenticated to review_budget_authenticator;
    alter role review_budget_authenticator set statement_timeout='30s';
    alter role authenticated set statement_timeout='8s';
    grant usage on schema public,api_private to authenticated;
    create function public.review_budget_test_setup() returns void language sql as $$select set_config('test.role','admin',true)$$;
    create function public.get_admin_review_worklist(p_queue_types text[] default null,p_search text default null,p_scope text default 'ready',p_sort text default 'priority',p_page integer default 1,p_per_page integer default 50)
    returns jsonb language sql stable set search_path='' as $$
     select api_private.get_admin_review_worklist(p_queue_types,p_search,p_scope,p_sort,p_page,p_per_page)
      ||jsonb_build_object('request_timeout',current_setting('statement_timeout'))$$;
    create function public.get_admin_review_work_summary() returns jsonb language sql stable set search_path='' as $$
     select api_private.get_admin_review_work_summary()||jsonb_build_object('request_timeout',current_setting('statement_timeout'))$$;
    grant execute on function public.get_admin_review_worklist(text[],text,text,text,integer,integer),public.get_admin_review_work_summary() to authenticated;
    """ + f"""
    do $test$declare signature text;begin
     foreach signature in array {signatures} loop
      execute replace(pg_get_functiondef(signature::regprocedure),'AS $function$','AS $function$SELECT pg_sleep(3); ');
      execute 'alter function '||signature||' reset statement_timeout';
     end loop;
    end $test$;
    """)
    with socket.socket() as port_socket:
        port_socket.bind(('127.0.0.1', 0))
        port = port_socket.getsockname()[1]
    env = dict(os.environ, PGRST_DB_URI='postgresql:///postgres?' + urlencode({
        'host': directory, 'port': '55503', 'user': 'review_budget_authenticator',
    }), PGRST_DB_SCHEMAS='public', PGRST_DB_ANON_ROLE='authenticated',
        PGRST_DB_PRE_REQUEST='public.review_budget_test_setup', PGRST_DB_POOL='1',
        PGRST_SERVER_HOST='127.0.0.1', PGRST_SERVER_PORT=str(port), PGRST_LOG_LEVEL='info',
        PGRST_DB_CHANNEL_ENABLED='true', PGRST_DB_CHANNEL='pgrst', PGRST_DB_CONFIG='true',
        PGRST_DB_HOISTED_TX_SETTINGS='statement_timeout,plan_filter.statement_cost_limit,default_transaction_isolation')
    base = f'http://127.0.0.1:{port}'
    log_path = Path(directory) / 'postgrest.log'
    with log_path.open('w') as log:
        rest = subprocess.Popen([binary], env=env, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(100):
                if rest.poll() is not None:
                    raise RuntimeError(log_path.read_text())
                try:
                    with urlopen(base, timeout=0.2):
                        break
                except (URLError, TimeoutError):
                    time.sleep(0.05)
            else:
                raise RuntimeError('PostgREST did not start: ' + log_path.read_text())

            def rpc(name, args):
                started = time.monotonic()
                request = Request(base + '/rpc/' + name, data=json.dumps(args).encode(), headers={'Content-Type': 'application/json'})
                try:
                    with urlopen(request, timeout=6) as response:
                        status, body = response.status, json.load(response)
                except HTTPError as response:
                    status, body = response.code, json.load(response)
                return status, body, time.monotonic() - started

            status, body, elapsed = rpc('get_admin_review_grouped_worklist', {'p_scope': 'human'})
            assert status == 200 and elapsed >= 2.5, (status, body, elapsed)
            sql(BUDGET_MIGRATION.read_text())
            timings = {}
            for grouped, native, args in [
                ('get_admin_review_grouped_worklist', 'get_admin_review_worklist', {'p_scope': 'human'}),
                ('get_admin_review_grouped_summary', 'get_admin_review_work_summary', {}),
            ]:
                for _ in range(4):
                    status, body, elapsed = rpc(grouped, args)
                    if status != 200:
                        break
                assert status == 500 and body.get('code') == '57014' and 1 <= elapsed < 2.5, (grouped, status, body, elapsed)
                timings[grouped] = round(elapsed, 3)
                assert sql("select count(*) from pg_stat_activity where pid<>pg_backend_pid() and state='active' and query like '%get_admin_review_grouped_%'") == '0'
                status, body, elapsed = rpc(native, args)
                assert status == 200 and body['request_timeout'] == '8s' and elapsed < 1.5, (native, status, body, elapsed)
            sql(f"""
            do $test$declare signature text;begin
             foreach signature in array {signatures} loop
              execute replace(pg_get_functiondef(signature::regprocedure),'SELECT pg_sleep(3); ','');
             end loop;
            end $test$;
            """)
            status, body, elapsed = rpc('get_admin_review_grouped_worklist', {'p_scope': 'human'})
            assert status == 200 and any(item['queue_type'] == 'review-group' for item in body['items']), (status, body)
            print('PASS: real PostgREST grouped read deadlines, terminated SQL, same-pool native fallback at 8s and fast grouped results', timings)
        except Exception:
            print(log_path.read_text()[-3500:])
            raise
        finally:
            rest.terminate()
            try:
                rest.wait(timeout=5)
            except subprocess.TimeoutExpired:
                rest.kill()
                rest.wait()

translation = (ROOT / 'supabase/migrations/99991797071187_i18n_translation_atomic_merge.sql').read_text()
translation = re.search(r'create or replace function public.merge_i18n_translation\([\s\S]*?\$fn\$;', translation).group()
job_policy = (ROOT / 'supabase/migrations/99991797263300_review_summary_shared_snapshot.sql').read_text()
job_policy = re.search(r'create or replace function api_private.review_job_needs_input\([\s\S]*?\$fn\$;', job_policy).group()
job_policy += "revoke all on function api_private.review_job_needs_input(text,integer,jsonb) from public,anon,authenticated;grant execute on function api_private.review_job_needs_input(text,integer,jsonb) to service_role;"
with tempfile.TemporaryDirectory(prefix='qg-proposal-groups-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o', f'-k {tmp} -p 55503 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG / 'psql'), '-X', '-h', tmp, '-p', '55503', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
          input=SCHEMA + WORKLIST + ';' + translation + MIGRATION.read_text() + SNAPSHOT_BEFORE
          + CONCURRENCY_MIGRATION.read_text()
          + job_policy + PAGING_BEFORE
          + PAGING_MIGRATION.read_text()
          + SNAPSHOT_AFTER + PAGING_CHECKS + CHECKS + SNAPSHOT_CHECKS
          + BUDGET_BEFORE + BUDGET_MIGRATION.read_text() * 2 + BUDGET_CHECKS, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stdout[-1800:] + result.stderr)
        command = [str(PG / 'psql'), '-X', '-h', tmp, '-p', '55503', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
        subprocess.run(command, input="set test.role='admin';select public.reset_groups();create table public.concurrent_snapshot as select public.group_id('tags') id,public.get_admin_review_group_details(public.group_id('tags'))->>'fingerprint' fp;", text=True, check=True, capture_output=True)
        worker = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        worker.stdin.write("set application_name='native-review-race';set test.role='admin';set deadlock_timeout='100ms';begin;select id from public.admin_review_cases where item->>'id'=public.id('a')::text for update;select pg_sleep(1);select public.admin_review_action('tags',public.id('a'),'approve',null,true,'{}');select public.reconcile_admin_review_cases('tags',array[public.id('a')]);commit;")
        worker.stdin.close()
        for _ in range(80):
            ready = subprocess.run(command + ['-Atc', "select exists(select 1 from pg_stat_activity where application_name='native-review-race' and wait_event='PgSleep')"], text=True, capture_output=True, check=True)
            if ready.stdout.strip() == 't':
                break
            time.sleep(0.025)
        else:
            raise RuntimeError('Native case worker did not acquire its lock')
        race = subprocess.run(command, input="set test.role='admin';set deadlock_timeout='100ms';set statement_timeout='5s';select public.expect_error($q$select public.decide_admin_review_group(id,fp,array['tags:'||public.id('a'),'tags:'||public.id('b')],'approve') from public.concurrent_snapshot$q$,'Suggestions or content changed');", text=True, capture_output=True)
        worker.wait(timeout=6)
        if race.returncode or worker.returncode:
            raise RuntimeError('Concurrent native/group decision failed: ' + race.stderr + worker.stderr.read())
        check_http_read_budgets(command, tmp)
        fixture = Path(__file__).with_name('review_grouped_page_projection.sql').read_text()
        stage = (ROOT / 'supabase/migrations/20261129132648_review_queue_stage_projection.sql').read_text()
        stage = stage[stage.index('CREATE OR REPLACE VIEW'):].replace(
            'c.review_confidence AS read_confidence',
            """c.review_confidence AS read_confidence,
            api_private.review_job_reason_needs_input(a.status,a.attempts,a.review_block_reason)
            OR coalesce(a.case_id is null and j.fingerprint=c.fingerprint and j.status='blocked' and j.attempts>=3,false) AS read_escalated""",
        ).replace('WHERE c.active AND', """WHERE c.active AND (c.review_queue_type is distinct from 'dedup-review' or exists (
          select 1 from public.dedup_review_queue d where d.id=(c.item->>'id')::uuid and d.status='open'
        )) AND""")
        fixture = fixture.replace('-- NATIVE_STAGE_VIEW', stage)
        fixture = fixture.replace('-- KEY_MIGRATION', KEY_MIGRATION.read_text())
        fixture = fixture.replace('-- FAST_PAGE_MIGRATION', FAST_PAGE_MIGRATION.read_text())
        fixture = fixture.replace('-- GROUPED_SNAPSHOT_MIGRATION', GROUPED_SNAPSHOT_MIGRATION.read_text())
        fixture = fixture.replace('-- INDEXED_LANDING_MIGRATION',
                                  INDEXED_LANDING_MIGRATION.read_text() + LANDING_HYDRATION_MIGRATION.read_text()
                                  + OVERLAY_LIVENESS_MIGRATION.read_text())
        projected = subprocess.run(command, input=fixture, text=True, capture_output=True)
        if projected.returncode:
            raise RuntimeError(projected.stdout[-2500:] + projected.stderr)
        print(projected.stderr.strip())
        print('PASS: global groups, title search, pagination, roles, native guards, atomic rollback, stale/unseen proposals, field conflicts, language isolation and scoped read budget replay')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'immediate', 'stop'], check=True, stdout=subprocess.DEVNULL)

