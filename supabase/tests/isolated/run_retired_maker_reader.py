#!/usr/bin/env python3
"""Exercise maker lifecycle and alias reads in disposable PostgreSQL."""
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION, = (ROOT / 'supabase/migrations').glob('*_retired_maker_reader_guard.sql')
BASELINE = ROOT / 'supabase/migrations/20261031172407_maker_portrait_credit_follows_mirror.sql'
reader = re.search(r'create or replace function api_private\.get_marketplace_brand\(.*?\$function\$;', BASELINE.read_text(), re.S).group()
columns = re.search(r'returns table\((.*?)\)\s+language', reader, re.S).group(1)
schema = """
create schema api_private;
create role anon nologin;
create role authenticated nologin;
create table marketplace_brands(
  id uuid primary key,slug text unique,display_name text,brand_key text,
  product_count integer,website text,logo_url text,logo_on_ink boolean,
  story text,ownership_tags text[],ownership_review_status text,
  publication_status text,profile_resolution jsonb,logo_origin_url text
);
create table marketplace_brand_slug_redirects(old_slug text primary key,brand_id uuid references marketplace_brands);
alter table marketplace_brands enable row level security;
alter table marketplace_brand_slug_redirects enable row level security;
insert into marketplace_brands
select md5(state||'-'||review)::uuid,state||'-'||review,'Maker '||state,state||review,
  2,'https://example.invalid','https://assets.invalid/current.png',null,'Published story',
  array['queer-owned'],review,state,
  jsonb_build_object('portrait_credit',jsonb_build_object(
    'image_url','https://assets.invalid/original.png','attribution','Fixture credit',
    'license','Fixture license','source_url','https://example.invalid/source',
    'license_url','https://example.invalid/license')),'https://assets.invalid/original.png'
from unnest(array['published','draft','retired','rejected'])state
cross join unnest(array['verified','pending','needs_review','rejected'])review;
insert into marketplace_brands
select md5(label)::uuid,label,'Extra maker',label,1,null,'https://assets.invalid/current.png',true,
  'Published extra story',array['queer-owned'],'verified',
  case when label='shadow' then 'retired' when label='null-lifecycle' then null else 'published' end,
  jsonb_build_object('portrait_credit',jsonb_build_object('image_url',
    case when label='current-credit' then 'https://assets.invalid/current.png' else 'https://assets.invalid/unrelated.png' end)),
  'https://assets.invalid/original.png'
from unnest(array['shadow','null-lifecycle','current-credit','stale-credit'])label;
insert into marketplace_brand_slug_redirects select 'legacy-'||slug,id from marketplace_brands;
insert into marketplace_brand_slug_redirects values('shadow',md5('published-verified')::uuid);
"""

with tempfile.TemporaryDirectory(prefix='qg-maker-reader-') as tmp:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    subprocess.run([str(PG / 'initdb'), '-D', tmp + '/data', '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    control = [str(PG / 'pg_ctl'), '-D', tmp + '/data', '-l', tmp + '/postgres.log']
    subprocess.run(control + ['-o', f'-k {tmp} -p {port} -h ""', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG / 'psql'), '-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', tmp, '-p', str(port), 'postgres']

    def sql(statement):
        result = subprocess.run(command, input=statement, text=True, capture_output=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    def value(statement):
        return json.loads(sql(statement))

    def rows(role, slug):
        return value(f"set role {role};select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.get_marketplace_brand('{slug}')r")

    try:
        sql(schema + reader + f"""
          create function public.get_marketplace_brand(p_slug text) returns table({columns})
          language sql stable set search_path='' as $$select *from api_private.get_marketplace_brand(p_slug=>$1)$$;
          revoke all on function api_private.get_marketplace_brand(text) from public;
          revoke all on function public.get_marketplace_brand(text) from public;
          grant usage on schema public,api_private to anon,authenticated;
          grant execute on function public.get_marketplace_brand(text),api_private.get_marketplace_brand(text) to anon,authenticated;
        """)
        slugs = value('select jsonb_agg(slug order by slug)from marketplace_brands')
        states = value('select jsonb_object_agg(slug,publication_status)from marketplace_brands')
        queries = [(role, slug) for role in ['anon', 'authenticated'] for name in slugs for slug in [name, 'legacy-' + name]]
        before = {(role, slug): rows(role, slug) for role, slug in queries}
        assert rows('anon', 'retired-verified'), 'Baseline must reproduce retired page leak'
        assert rows('anon', 'legacy-rejected-verified'), 'Baseline must reproduce rejected alias leak'
        snapshot = sql('select jsonb_agg(to_jsonb(b)order by id)from marketplace_brands b')
        aliases = sql('select jsonb_agg(to_jsonb(r)order by old_slug)from marketplace_brand_slug_redirects r')
        signature_query = "select jsonb_agg(jsonb_build_array(oid,prosecdef,provolatile,proconfig,proacl)order by oid)from pg_proc where oid in('api_private.get_marketplace_brand(text)'::regprocedure,'public.get_marketplace_brand(text)'::regprocedure)"
        signature = sql(signature_query)
        migration = MIGRATION.read_text()
        for _ in range(2):
            sql('begin;' + migration + 'commit;')
            for role, slug in queries:
                canonical_slug = slug.removeprefix('legacy-')
                result = rows(role, slug)
                if states[canonical_slug] in ['published', 'draft']:
                    assert result == before[role, slug], (role, slug, result)
                    row, = result
                    assert row['is_approved'] == (states[canonical_slug] == 'published')
                    if canonical_slug.startswith('draft-'):
                        assert row['story'] is None and row['logo_credit'] is None
                    elif canonical_slug.startswith('published-'):
                        assert row['story'] == 'Published story' and row['logo_credit'] is not None
                    if canonical_slug.endswith(('-pending', '-needs_review', '-rejected')):
                        assert row['ownership_tags'] == []
                    else:
                        assert row['ownership_tags'] == ['queer-owned']
                else:
                    assert result == [], (role, slug, result)
            assert rows('anon', 'missing') == []
            assert rows('anon', 'shadow') == [], 'Retired direct slug must not fall through to published alias'
            assert rows('anon', 'current-credit')[0]['logo_credit'] is not None
            assert rows('anon', 'stale-credit')[0]['logo_credit'] is None
            assert sql(signature_query) == signature, 'Function OIDs, privileges or execution properties changed'
            assert sql('select jsonb_agg(to_jsonb(b)order by id)from marketplace_brands b') == snapshot
            assert sql('select jsonb_agg(to_jsonb(r)order by old_slug)from marketplace_brand_slug_redirects r') == aliases
        denied = subprocess.run(command, input='set role anon;select *from marketplace_brands;', text=True, capture_output=True)
        assert denied.returncode != 0 and 'permission denied' in denied.stderr
        print(json.dumps({'roles': 2, 'makers': len(slugs), 'directAndAliasReadsPerReplay': len(queries), 'replays': 2, 'unchangedRecords': True, 'unchangedPrivileges': True}))
    finally:
        subprocess.run(control + ['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: maker lifecycle, aliases, draft browsing, ownership/story/portrait gates, privileges and replay')
