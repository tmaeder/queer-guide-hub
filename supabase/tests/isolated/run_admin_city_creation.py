#!/usr/bin/env python3
"""Exercise admin authorization and resolver delegation on disposable PostgreSQL."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION, = (ROOT / 'supabase/migrations').glob('*_admin_city_creation_gateway.sql')
ADMIN = '00000000-0000-0000-0000-000000000001'
MEMBER = '00000000-0000-0000-0000-000000000002'
COUNTRY = '00000000-0000-0000-0000-000000000003'
SCHEMA = f"""
create schema auth; create schema api_private;
create role authenticated; create role anon; create role service_role;
grant usage on schema auth,api_private to authenticated,anon;
create type public.app_role as enum('admin','moderator');
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table api_private.roles(user_id uuid,role public.app_role);
insert into api_private.roles values('{ADMIN}','admin');
create function api_private.has_role_jwt(wanted public.app_role) returns boolean
language sql security definer set search_path='' as $$
 select exists(select 1 from api_private.roles where user_id=auth.uid() and role=wanted) $$;
create function public.city_resolve_or_create(
 p_name text,p_country_id uuid default null,p_country_code text default null,
 p_region_hint text default null,p_lat numeric default null,p_lng numeric default null,
 p_wikidata_qid text default null,p_source_slug text default 'unknown',
 p_source_entity_id text default null,p_allow_create boolean default true,
 p_actor text default 'resolver',p_requester text default null,p_requester_ref uuid default null,
 p_postal_code text default null
) returns table(city_id uuid,action text,match_type text,confidence numeric,reason text,candidates jsonb)
language sql security definer set search_path='' as $$
 select '{COUNTRY}'::uuid,p_name,'probe',1::numeric,null::text,
 jsonb_build_object('country',p_country_id,'region',p_region_hint,'lat',p_lat,'lng',p_lng,
 'qid',p_wikidata_qid,'source',p_source_slug,'actor',p_actor,'create',p_allow_create) $$;
revoke all on function public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text) to service_role;
"""

with tempfile.TemporaryDirectory(prefix='qg-admin-city-') as directory:
    data = str(Path(directory) / 'db')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
                   check=True, stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'), '-D', data, '-l', directory+'/pg.log']
    subprocess.run(control+['-o', f'-k {directory} -p 55504 -c listen_addresses= -c fsync=off', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    args = [str(PG/'psql'), '-XqAt', '-h', directory, '-p', '55504', '-d', 'postgres',
            '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']

    def run(sql, error=None):
        result = subprocess.run(args, input=sql, text=True, capture_output=True)
        if error:
            assert result.returncode != 0 and error in result.stderr, result.stderr
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout.strip().splitlines()[-1] if result.stdout.strip() else ''

    def caller(user, sql):
        return f"set role authenticated;set request.jwt.claim.sub='{user}';" + sql

    try:
        run(SCHEMA)
        for _ in range(2):
            run(MIGRATION.read_text())
        signature = '(text,uuid,text,numeric,numeric,text,text,text)'
        for schema in ('public', 'api_private'):
            name = schema + '.admin_city_resolve_or_create' + signature
            assert run(f"select has_function_privilege('anon','{name}','execute')") == 'f'
            assert run(f"select has_function_privilege('authenticated','{name}','execute')") == 't'
            run(caller(MEMBER, f"select * from {schema}.admin_city_resolve_or_create('created')"), '42501')
            run(caller('', f"select * from {schema}.admin_city_resolve_or_create('created')"), '42501')
        for action in ('created', 'matched', 'raced', 'refused'):
            row = json.loads(run(caller(ADMIN, f"select to_jsonb(x) from public.admin_city_resolve_or_create('{action}',"
                f"'{COUNTRY}','Region',1.25,2.5,'Q123') x")))
            assert row['action'] == action
            assert row['candidates'] == {'country': COUNTRY, 'region': 'Region', 'lat': 1.25,
                'lng': 2.5, 'qid': 'Q123', 'source': 'admin-cms', 'actor': 'admin', 'create': True}
        row = json.loads(run(caller(ADMIN, "select to_jsonb(x) from public.admin_city_resolve_or_create("
            "'created',p_actor=>'table-import',p_source_slug=>'admin-table-import') x")))
        assert row['candidates']['actor'] == 'table-import'
        for extra in ("p_actor=>'resolver'", "p_source_slug=>'other'", "p_actor=>null",
                      "p_source_slug=>null", "p_actor=>'table-import'"):
            run(caller(ADMIN, f"select * from public.admin_city_resolve_or_create('created',{extra})"), '22023')
        original = 'public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)'
        assert run(f"select has_function_privilege('authenticated','{original}','execute')") == 'f'
        assert run(f"select has_function_privilege('service_role','{original}','execute')") == 't'
        assert run("select prosecdef from pg_proc where oid=('public.admin_city_resolve_or_create"+signature+"')::regprocedure") == 'f'
        run("create or replace function api_private.has_role_jwt(wanted public.app_role) returns boolean language sql as $$select null::boolean$$")
        run(caller(ADMIN, "select * from public.admin_city_resolve_or_create('created')"), '42501')
        print('PASS: admin-only gateway, direct private guard, resolver outcomes/arguments, bulk actor, unchanged original ACL, replay')
    finally:
        subprocess.run(control+['-m', 'immediate', 'stop'], check=True, stdout=subprocess.DEVNULL)
