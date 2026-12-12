#!/usr/bin/env python3
"""Exercise navigation totals and role/message isolation in disposable PostgreSQL."""
import os
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991797087053_admin_navigation_counts.sql'
patch = MIGRATION.read_text()
ownership_patch = next((ROOT / 'supabase/migrations').glob('*_admin_navigation_ownership_count.sql')).read_text()
sources = re.findall(r"\('[^']+', '([^']+)', '[^']+', [123]\)", (patch + ownership_patch))
content_tables = re.search(r'foreach v_table in array array\[([^]]+)\]', patch).group(1)
redirect_tables = re.findall(r"'([^']+)'", re.findall(r'foreach v_table in array array\[([^]]+)\]', patch)[1])
tables = set(sources + redirect_tables + re.findall(r"'([^']+)'", content_tables) + [
    'contact_center_tickets', 'regions', 'continents', 'image_assets', 'cms_media', 'admin_lifecycle_audit',
    'community_submissions', 'admin_messages', 'scrape_sources', 'ingestion_sources',
    'content_graph_stats', 'styleguide_rules', 'styleguide_terms', 'styleguide_examples',
])
special = {
    'admin_automations': 'id integer, name text, slug text unique, description text, action jsonb, trigger jsonb, schedule text, enabled boolean, managed_by text, can_run_now boolean, can_dry_run boolean',
    'redirects': 'id integer, type text, slug text',
    'news_articles': 'id integer, author text',
    'image_assets': 'id integer, status text',
    'admin_lifecycle_audit': 'action text, restored_at timestamptz, row_snapshot jsonb',
    'community_submissions': 'content_type text, feedback_status text',
    'admin_messages': 'sender_id uuid, recipient_id uuid, is_draft boolean',
    'content_graph_stats': 'snapshot jsonb',
}
schema = """
create role anon; create role authenticated; create role service_role;
create schema api_private; create schema auth; create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.unschedule(text) returns boolean language sql as $$
 delete from cron.job where jobname=$1 returning true $$;
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$
 begin insert into cron.job values ($1,$2,$3); return 1; end $$;
create type public.app_role as enum ('admin','moderator','editor','viewer');
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$
 select current_setting('request.role', true) $$;
create function public.has_any_role_jwt(public.app_role[]) returns boolean language sql stable as $$
 select current_setting('request.staff_role', true) = any($1::text[]) $$;
grant usage on schema public, api_private, auth to anon, authenticated, service_role;
"""
schema += '\n'.join(f'create table public.{table} ({special.get(table, "id integer")});' for table in sorted(tables))
schema += """
insert into listing_owner_claims values (1),(2),(3);
insert into profiles values (1),(2);
insert into contact_center_tickets values (1),(2),(3);
insert into countries values (1);
insert into cities values (1),(2);
insert into queer_villages values (1),(2),(3);
insert into regions values (1);
insert into continents values (1);
insert into venues values (1),(2);
insert into competitions values (1);
insert into redirects values (1,'SHORT','flyer-events-zurich'),(2,'SHORT','other'),(3,'EXACT','flyer-help-basel');
insert into news_articles values (1,'Alex'),(2,'Alex'),(3,'Bo'),(4,''),(5,'  '),(6,null);
insert into image_assets values (1,'active'),(2,'active'),(3,'deleted');
insert into cms_media values (1);
insert into community_submissions values ('feedback','new'),('feedback','closed'),('event','new');
insert into admin_lifecycle_audit values ('delete',null,'{}'),('delete',now(),'{}'),('delete',null,null);
insert into content_graph_stats values ('{"nodes":[{"count":7},{"count":13}]}');
insert into admin_messages values
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',false),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',false),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',true);
update pg_class set reltuples=25000 where oid='public.events'::regclass;
set request.role='authenticated';
set request.uid='00000000-0000-0000-0000-000000000001';
"""
checks = """
set request.uid='00000000-0000-0000-0000-000000000001';
set role authenticated;
set request.staff_role='viewer';
do $$begin
 begin
  perform public.get_admin_navigation_counts();
  raise exception 'Non-staff user received navigation data';
 exception when insufficient_privilege then null;
 end;
end$$;
set request.staff_role='editor';
do $$declare c jsonb := public.get_admin_navigation_counts(); begin
 if (c#>>'{all-content,count}')::bigint <> 25012 then raise exception 'Aggregate includes restricted records'; end if;
 if c ?| array['users','security','automation','data-sources','organizations','news-authors'] then
  raise exception 'Editor received elevated counts'; end if;
 if (c#>>'{events,count}')::bigint <> 25000 or not (c#>>'{events,approximate}')::boolean then
  raise exception 'Large corpus estimate is missing or unlabelled'; end if;
 if (c#>>'{guides,count}')::bigint <> 0 then raise exception 'Empty registry is not zero'; end if;
 if (c#>>'{geography,count}')::bigint <> 6 then raise exception 'Geography includes filter options'; end if;
 if (c#>>'{media-library,count}')::bigint <> 3 then raise exception 'Media scope is incorrect'; end if;
 if (c#>>'{trash,count}')::bigint <> 1 then raise exception 'Trash scope is incorrect'; end if;
 if (c#>>'{feedback,count}')::bigint <> 1 then raise exception 'Feedback scope is incorrect'; end if;
 if (c#>>'{postfach,count}')::bigint <> 2 then raise exception 'Staff mailbox scope is incorrect'; end if;
end$$;
set request.staff_role='moderator';
do $$declare c jsonb := public.get_admin_navigation_counts(); begin
 if (c#>>'{all-content,count}')::bigint <> 25013 then raise exception 'Moderator aggregate includes admin records'; end if;
 if (c#>>'{news-authors,count}')::bigint <> 2 then raise exception 'Author total is incorrect'; end if;
 if c ? 'ownership' then raise exception 'Ownership claim totals leaked to moderator'; end if;
 if not c ? 'automation' or c ? 'users' then raise exception 'Moderator role scope is incorrect'; end if;
end$$;
set request.staff_role='admin';
do $$declare c jsonb := public.get_admin_navigation_counts(); begin
 if (c#>>'{all-content,count}')::bigint <> 25018 then raise exception 'Admin aggregate is incomplete'; end if;
 if (c#>>'{postfach,count}')::bigint <> 3 or c#>>'{postfach,unit}' <> 'contact center tickets' then raise exception 'Contact center totals are incorrect'; end if;
 if c#>>'{events,asOf}' is null or c#>>'{events,minRank}' is not null then raise exception 'Snapshot metadata incorrect'; end if;
 if (c#>>'{ownership,count}')::bigint <> 3 then raise exception 'Ownership claim total is incorrect'; end if;
 if (c#>>'{users,count}')::bigint <> 2 then raise exception 'User total is incorrect'; end if;
 if (c#>>'{content-graph,count}')::bigint <> 20 then raise exception 'Graph snapshot total is incorrect'; end if;
 if (c#>>'{marketing-overview,count}')::bigint <> 1 then raise exception 'Flyer short-link count is incorrect'; end if;
 if (select count(*) from jsonb_object_keys(c)) <> 34 then raise exception 'Missing backend navigation counts: %',c; end if;
end$$;
set request.staff_role='editor';
set request.uid='00000000-0000-0000-0000-000000000009';
do $$begin
 if (public.get_admin_navigation_counts()#>>'{postfach,count}')::bigint <> 0 then
  raise exception 'Another staff mailbox leaked'; end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('authenticated','api_private.compute_admin_navigation_counts()','execute')
 or has_function_privilege('authenticated','api_private.refresh_admin_navigation_counts()','execute') then
  raise exception 'Staff can trigger heavy computation'; end if;
 if has_function_privilege('anon','public.get_admin_navigation_counts()','execute')
 or has_function_privilege('anon','api_private.get_admin_navigation_counts()','execute') then
  raise exception 'Anonymous execution is enabled'; end if;
 if (select prosecdef from pg_proc where oid='public.get_admin_navigation_counts()'::regprocedure) then
  raise exception 'Public facade bypasses RLS'; end if;
end$$;
reset role;
update news_articles set author='One';
alter table image_assets rename to unavailable_image_assets;
set role authenticated;
set request.staff_role='moderator';
do $$begin
 if (public.get_admin_navigation_counts()#>>'{news-authors,count}')::bigint <> 2 then
  raise exception 'Read bypassed shared snapshot'; end if;
end$$;
reset role;
alter table unavailable_image_assets rename to image_assets;
select api_private.refresh_admin_navigation_counts();
set role authenticated;
do $$begin
 if (public.get_admin_navigation_counts()#>>'{news-authors,count}')::bigint <> 1 then
  raise exception 'Refresh failed to replace snapshot'; end if;
end$$;
reset role;
update news_articles set author=case id when 1 then 'Alex' when 2 then 'Alex' when 3 then 'Bo' when 4 then '' when 5 then '  ' else null end;
select api_private.refresh_admin_navigation_counts();
"""
with tempfile.TemporaryDirectory(prefix='qg-navigation-counts-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', data, '-l', str(Path(tmp)/'postgres.log'), '-o', f'-k {tmp} -p 55493 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG/'psql'), '-Xq', '-h', tmp, '-p', '55493', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=schema+patch+ownership_patch+checks+patch+ownership_patch+checks, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        print('Navigation counts: role gates, mailbox isolation, zero/estimated totals, scopes and migration replay passed.')
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', data, '-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
