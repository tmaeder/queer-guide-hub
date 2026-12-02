#!/usr/bin/env python3
"""Run spots migrations and visibility/slug regressions in disposable PostgreSQL."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
SCHEMA = """
create role anon; create role authenticated; create role service_role;
create schema api_private; create schema auth;
grant usage on schema api_private, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table cities(id uuid primary key, name text);
create table venues(id uuid primary key, slug text unique, name text, category text,
 city text, city_id uuid, country_id uuid, latitude numeric, longitude numeric,
 images text[], logo_url text, duplicate_of_id uuid, closed_at timestamptz,
 data_source text, safety_gated boolean default false);
create table organizations(id uuid primary key, slug text unique, name text, roles text[],
 city_id uuid, country_id uuid, latitude double precision, longitude double precision,
 logo_url text, duplicate_of_id uuid, primary_venue_id uuid, status text default 'active',
 safety_gated boolean default false);
create table spots(id uuid primary key, kind text, slug text, duplicate_of_id uuid, safety_gated boolean);
create table org_slug_redirects(old_slug text primary key, organization_id uuid);
create function spots_sync() returns trigger language plpgsql as $$ begin
 insert into spots values(new.id,case when tg_table_name='venues' then 'place' else 'organization' end,
 coalesce(new.slug,new.id::text),new.duplicate_of_id,new.safety_gated)
 on conflict(id) do update set slug=excluded.slug,duplicate_of_id=excluded.duplicate_of_id,
 safety_gated=excluded.safety_gated;
 return new; end $$;
create trigger trg_spots_sync after insert or update on venues for each row execute function spots_sync();
create trigger trg_spots_sync after insert or update on organizations for each row execute function spots_sync();
insert into venues(id,slug,name) values(md5('venue')::uuid,'shared','Venue');
insert into organizations(id,slug,name) values(md5('org')::uuid,'shared','Organization');
insert into organizations(id,slug,name) values(md5('suffix')::uuid,'shared-org','Suffix occupied');
insert into spots values(md5('orphan-place')::uuid,'place','orphan',null,false),
 (md5('orphan-org')::uuid,'organization','orphan',null,false);
"""
ASSERTIONS = """
do $$ begin
 if (select slug from organizations where id=md5('org')::uuid)
    <> 'shared-'||left(md5('org'),8) then raise exception 'collision suffix failed'; end if;
 if not exists(select 1 from org_slug_redirects where old_slug='shared' and organization_id=md5('org')::uuid)
 then raise exception 'old URL lost'; end if;
 if (select count(*) from spots where slug='orphan')<>1 then raise exception 'snapshot orphan collision'; end if;
end $$;
insert into organizations(id,slug,name) values(md5('new-org')::uuid,'shared','New organization');
insert into venues(id,slug,name) values(md5('new-venue')::uuid,'shared-org','New venue');
do $$ begin
 if (select slug from organizations where id=md5('new-org')::uuid) <> 'shared-'||left(md5('new-org'),8)
 then raise exception 'insert organization slug conflict'; end if;
 if (select slug from venues where id=md5('new-venue')::uuid) <> 'shared-org-'||left(md5('new-venue'),6)
 then raise exception 'insert venue slug conflict'; end if;
 begin
   insert into spots values(md5('collision')::uuid,'place','shared',null,false);
   raise exception 'unique index missing';
 exception when unique_violation then null; end;
end $$;
insert into organizations(id,slug,name,duplicate_of_id) values(md5('restored')::uuid,'shared','Restored',md5('org')::uuid);
update organizations set duplicate_of_id=null where id=md5('restored')::uuid;
insert into venues(id,slug,name,safety_gated) values(md5('gated-place')::uuid,'gated-place','Gated place',true);
insert into organizations(id,slug,name,safety_gated) values(md5('gated-org')::uuid,'gated-org','Gated organization',true);
insert into venues(id,slug,name,data_source) values(md5('refuge')::uuid,'refuge','Refuge','refuge-restrooms');
insert into venues(id,slug,name,closed_at) values(md5('closed')::uuid,'closed','Closed',now());
insert into organizations(id,slug,name,primary_venue_id) values(md5('shadow')::uuid,'shadow','Shadow',md5('venue')::uuid);
insert into organizations(id,slug,name,status) values(md5('inactive')::uuid,'inactive','Inactive','inactive');
update organizations set roles=array['support'] where id=md5('org')::uuid;
set role anon;
do $$ begin
 if exists(select 1 from list_spots(p_limit=>100) where slug in('gated-place','gated-org','refuge','closed','shadow','inactive'))
 then raise exception 'anonymous visibility leak'; end if;
 if (select count(*) from list_spots(p_role=>'support'))<>1 then raise exception 'role filter'; end if;
 if exists(select 1 from list_spots(p_kind=>'place') where kind<>'place') then raise exception 'kind filter'; end if;
 if (select count(*) from list_spots(p_q=>'New organization'))<>1 then raise exception 'search filter'; end if;
 if (select count(*) from list_spots(p_limit=>1,p_offset=>1))<>1 then raise exception 'pagination'; end if;
 if (select count(*) from list_spots(p_limit=>0))<>0 then raise exception 'limit'; end if;
 if has_function_privilege('anon','public.spots_slug_taken(text,uuid)','execute')
 then raise exception 'internal helper exposed'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',md5('member'),false);
set role authenticated;
do $$ begin
 if (select count(*) from list_spots(p_q=>'Gated'))<>2 then raise exception 'member visibility'; end if;
end $$;
reset role;
"""

with tempfile.TemporaryDirectory(prefix='qg-spots-p3-') as directory:
    data = Path(directory) / 'db'
    subprocess.run([str(PG / 'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    control = [str(PG / 'pg_ctl'), '-D', str(data), '-l', directory + '/pg.log']
    subprocess.run(control + ['-o', f'-k {directory} -p 55503 -c listen_addresses= -c shared_buffers=16MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG / 'psql'), '-h', directory, '-p', '55503', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1']
    try:
        sql = SCHEMA
        for name in ('spots_p3_unique_slugs', 'spots_p3_list'):
            files = list((ROOT / 'supabase/migrations').glob(f'*_{name}.sql'))
            assert len(files) == 1
            sql += '\nbegin;\n' + files[0].read_text() + '\ncommit;\n'
        subprocess.run(command, input=sql + ASSERTIONS, text=True, check=True, stdout=subprocess.DEVNULL)
        print('PASS: spots migrations, collision suffixes, redirects, restored duplicates, index, role/search/pagination filters, anonymous and member visibility, helper grants')
    finally:
        subprocess.run(control + ['-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
