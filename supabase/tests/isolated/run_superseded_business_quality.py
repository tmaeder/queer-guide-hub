#!/usr/bin/env python3
"""Run the real reconciler migrations in a disposable native PostgreSQL cluster."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
def binary(name):
    path = str(Path(os.environ['PG_BINDIR']) / name) if os.environ.get('PG_BINDIR') else shutil.which(name)
    if not path:
        raise SystemExit(f'{name} missing; set PG_BINDIR')
    return path

schema = """
create role anon; create role authenticated; create role service_role;
create function assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_setting('test.allow_internal',true)='false' then raise insufficient_privilege;end if;
end$$;
create table organizations(id uuid primary key default gen_random_uuid(),name text,
 duplicate_of_id uuid,quality_dimensions jsonb default '{}',quality_checked_at timestamptz default now(),
 safety_gated boolean default true,status text default 'active');
create index organizations_duplicate_of_idx on organizations(duplicate_of_id)where duplicate_of_id is not null;
create table entity_quality_findings(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,
 dimension text,state text,reason_code text,evidence jsonb default '{}',checked_at timestamptz,
 waived_at timestamptz,waived_by uuid,unique(entity_type,entity_id,dimension));
create table business_brand_quality_events(id uuid default gen_random_uuid(),entity_type text,entity_id uuid,
 dimension text,previous_value jsonb,new_value jsonb,reason_code text);
create function reconcile_organization_link_roles()returns void language sql as 'select';
create function refresh_business_brand_quality()returns void language plpgsql as $$begin
  perform public.reconcile_organization_link_roles();
end$$;
"""
original = ROOT / 'supabase/migrations/20261022175227_superseded_business_quality_findings.sql'
patches = list((ROOT / 'supabase/migrations').glob('*_bound_superseded_business_candidates.sql'))
if len(patches) != 1:
    raise SystemExit('Exactly one bounded candidate migration required')
sql = schema + original.read_text() + """
create table original_contract as select proacl,proconfig,proowner,prosecdef from pg_proc
 where oid='reconcile_superseded_business_findings(integer,boolean)'::regprocedure;
""" + patches[0].read_text()
sql += (HERE / 'superseded_business_quality.sql').read_text()
sql += (HERE / 'bounded_superseded_business_quality.sql').read_text()
drain = (ROOT / 'supabase/migrations/99991796154065_drain_dead_review_groups.sql').read_text()
sql += """
create schema api_private; create schema auth;
create function auth.uid()returns uuid language sql as 'select null::uuid';
create table admin_automations(slug text,enabled boolean);
create table cities(id uuid,duplicate_of_id uuid,seo_indexable boolean,description text,
 description_i18n jsonb,field_provenance jsonb,curated_image_url text,image_flagged boolean,updated_at timestamptz);
create table ai_suggestions(entity_id uuid,locale text,current_value jsonb,proposed_value jsonb,
 suggestion_type text,entity_type text,status text,created_at timestamptz);
create table review_queue(id uuid,entity_id uuid,entity_type text,status text,review_type text,
 resolved_by uuid,resolved_at timestamptz,created_at timestamptz,details jsonb);
create table image_asset_links(entity_type text,entity_id uuid,role text,asset_id uuid);
create table image_assets(id uuid,is_flagged boolean,status text);
create table venues(id uuid,organization_id uuid,duplicate_of_id uuid,closed_at timestamptz,
 verified boolean,verified_by uuid,verification_source text,verification_evidence jsonb);
create table marketplace_brands(id uuid,organization_id uuid,quality_dimensions jsonb);
create table hotels(organization_id uuid,duplicate_of_id uuid);
create table marketplace_merchants(organization_id uuid);
create table affiliate_partners(organization_id uuid);
create table news_sources(organization_id uuid);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create schema extensions; create extension pgcrypto with schema extensions;
"""
sql += drain[drain.index('create function api_private.reconcile_dead_review_groups'):drain.index('do $hook$')]
sql += """
create table drain_contract as select proacl,proconfig,proowner,prosecdef from pg_proc
 where oid='api_private.reconcile_dead_review_groups(integer,boolean)'::regprocedure;
"""
sql += (ROOT / 'supabase/migrations/99991796158379_bound_review_business_cleanup.sql').read_text()
sql += """
begin;
insert into organizations(id,name)values(md5('drain-live')::uuid,'Live');
insert into organizations(id,name,duplicate_of_id)
 select md5('drain-duplicate-'||n)::uuid,'Duplicate',md5('drain-live')::uuid from generate_series(1,25)n;
insert into entity_quality_findings(entity_type,entity_id,dimension,state,reason_code)
 select 'organization',id,'contact','pending','missing' from organizations where duplicate_of_id is not null;
do $test$
declare r jsonb;
begin
 r:=api_private.reconcile_dead_review_groups(500,true);
 if (r#>>'{business_superseded,organizations_examined}')::int<>10
 then raise exception 'Scheduled business dry run exceeded ten: %',r;end if;
 if exists(select 1 from business_brand_quality_events)then raise exception 'Dry run wrote audits';end if;
 r:=api_private.reconcile_dead_review_groups(0,false);
 if (r#>>'{business_superseded,organizations_examined}')::int<>0 then raise exception 'Zero batch wrote: %',r;end if;
 r:=api_private.reconcile_dead_review_groups(200,false);
 if (r#>>'{business_superseded,findings_reconciled}')::int<>10
 then raise exception 'Scheduled business write batch: %',r;end if;
 if (select count(*)from business_brand_quality_events)<>10
 or (select count(*)from entity_quality_findings where state='pending')<>15
 then raise exception 'Write bounds or per-finding audit lost';end if;
 if exists(select 1 from drain_contract b join pg_proc p on p.oid='api_private.reconcile_dead_review_groups(integer,boolean)'::regprocedure
 where b.proacl is distinct from p.proacl or b.proconfig is distinct from p.proconfig
 or b.proowner is distinct from p.proowner or b.prosecdef is distinct from p.prosecdef)
 then raise exception 'Dead review drain security contract changed';end if;
 raise notice 'Scheduled business drain: real function, dry run, zero, ten-row write/audit bounds and security passed';
end $test$;
rollback;
"""
with tempfile.TemporaryDirectory(prefix='qg-superseded-business-') as tmp:
    data = Path(tmp) / 'data'
    subprocess.run([binary('initdb'), '-D', str(data), '-A', 'trust', '--no-locale'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([binary('pg_ctl'), '-D', str(data), '-l', str(Path(tmp) / 'postgres.log'),
                    '-o', f'-k {tmp} -p 55487 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        subprocess.run([binary('psql'), '-h', tmp, '-p', '55487', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
                       input=sql, text=True, check=True)
    finally:
        subprocess.run([binary('pg_ctl'), '-D', str(data), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
