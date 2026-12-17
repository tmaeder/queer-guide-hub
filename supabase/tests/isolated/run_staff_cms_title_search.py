#!/usr/bin/env python3
"""Verify staff-only indexed search and PostgREST-style filters on isolated Postgres."""
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[3]
pg = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migrations = root / 'supabase/migrations'
schema = """
create schema auth;
create schema api_private;
create schema extensions;
create extension pg_trgm with schema extensions;
create role authenticated;
create role anon;
grant usage on schema auth,api_private to authenticated,anon;
create type public.app_role as enum('admin','moderator','editor','user');
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function api_private.has_any_role_jwt(wanted public.app_role[]) returns boolean
language sql stable security definer set search_path='' as $$
 select nullif(current_setting('request.jwt.claim.user_role',true),'')::public.app_role = any(wanted) $$;
create table public.news_articles(id int primary key,title text,published_at int,
 archived_at int,duplicate_of_id int);
create table public.marketplace_listings(id int primary key,title text,updated_at int,
 status text,duplicate_of_id int);
insert into news_articles select i,'News story '||i,i,null,null from generate_series(1,70200) i;
insert into marketplace_listings
 select i,'Listing '||i,i,'active',null from generate_series(1,86200) i;
insert into news_articles values (90001,'Rare banner',1,null,null),
 (90002,'Rare banner latest',2,null,null),(90003,'Rare banner archive',3,1,null),
 (90004,'Rare banner duplicate',4,null,90001);
insert into marketplace_listings values (90001,'Rare banner',1,'active',null),
 (90002,'Rare banner latest',2,'active',null),(90003,'Rare banner inactive',3,'inactive',null),
 (90004,'Rare banner duplicate',4,'active',90001);
alter table news_articles enable row level security;
alter table marketplace_listings enable row level security;
grant select on news_articles,marketplace_listings to authenticated,anon;
create policy news_read on news_articles for select using
 (archived_at is null or api_private.has_any_role_jwt('{admin,moderator,editor}'));
create policy market_read on marketplace_listings for select using
 (status='active' or api_private.has_any_role_jwt('{admin,moderator,editor}'));
analyze news_articles,marketplace_listings;
"""

with tempfile.TemporaryDirectory(prefix='staff-cms-search-') as directory:
    data = str(Path(directory) / 'db')
    subprocess.run([str(pg / 'initdb'), '-D', data, '-A', 'trust', '--encoding=UTF8',
                    '--no-locale'], check=True, stdout=subprocess.DEVNULL)
    control = [str(pg / 'pg_ctl'), '-D', data, '-l', directory + '/pg.log']
    subprocess.run(control + ['-o', f'-k {directory} -c listen_addresses= -c fsync=off',
                              '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    args = [str(pg / 'psql'), '-XqAt', '-h', directory, '-d', 'postgres',
            '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']

    def run(sql, error=None):
        result = subprocess.run(args, input=sql, text=True, capture_output=True)
        if error:
            assert result.returncode and error in result.stderr, result.stderr
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    def staff(role, sql):
        return ("set role authenticated; set statement_timeout='2s'; "
                "set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'; "
                f"set request.jwt.claim.user_role='{role}'; " + sql)

    try:
        run(schema)
        for suffix in ('news_admin_title_search_index', 'marketplace_admin_title_search_index',
                       'staff_cms_title_search'):
            migration, = migrations.glob(f'*_{suffix}.sql')
            run(migration.read_text())
        for table, scope, sort, archive in (
            ('news_articles', 'archived_at is null', 'published_at', 'archived_at is not null'),
            ('marketplace_listings', "status <> 'inactive'", 'updated_at', "status='inactive'"),
        ):
            endpoint = f'admin_search_{table}'
            query = f"from public.{endpoint}('%RARE BANNER%')"
            for role in ('admin', 'moderator', 'editor'):
                assert run(staff(role, f"select count(*) {query} where {scope} and duplicate_of_id is null")) == '2'
                assert run(staff(role, f"select id {query} where {scope} and duplicate_of_id is null order by {sort} desc limit 1 offset 1")) == '90001'
                assert run(staff(role, f"select id {query} where {archive}")) == '90003'
                assert run(staff(role, f"select count(*) from public.{endpoint}('%no match here%')")) == '0'
            for namespace in ('public', 'api_private'):
                run(f"set role anon; select * from {namespace}.{endpoint}('%RARE%')", '42501')
                run(staff('user', f"select * from {namespace}.{endpoint}('%RARE%')"), '42501')
                run(f"set role authenticated; select * from {namespace}.{endpoint}('%RARE%')", '42501')
            assert run(f"set role anon; select count(*) from {table} where id=90001") == '1'
            assert run(f"set role anon; select count(*) from {table} where id=90003") == '0'
            plan = run(f"explain select * from {table} where title ilike '%RARE BANNER%'")
            assert f'{table}_title_trgm_idx' in plan, plan
        print('PASS: staff search roles, default and archive filters, pagination, exact counts, indexed plans')
    finally:
        subprocess.run(control + ['-m', 'immediate', 'stop'], check=True,
                       stdout=subprocess.DEVNULL)
