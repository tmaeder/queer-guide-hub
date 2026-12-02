#!/usr/bin/env python3
"""Run spots migrations and visibility/slug regressions in disposable PostgreSQL."""
import os
import json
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
insert into cities values(md5('city')::uuid,'Canonical city');
insert into venues(id,slug,name,city,city_id,country_id,images,logo_url,safety_gated,closed_at,data_source)
select md5('sample-venue-'||i)::uuid,'sample-venue-'||i,'Sample '||lpad(i::text,3,'0'),
 'Fallback city',case when i%2=0 then md5('city')::uuid end,md5('country-'||(i%2))::uuid,
 case when i%3=0 then array['https://example.com/venue.jpg'] when i%3=1 then '{}'::text[] end,
 case when i%5=0 then 'https://example.com/logo.jpg' end,i%11=0,
 case when i%13=0 then now() end,case when i%17=0 then 'refuge-restrooms' end
from generate_series(1,200) i;
insert into organizations(id,slug,name,city_id,country_id,logo_url,roles,safety_gated,status,primary_venue_id)
select md5('sample-org-'||i)::uuid,'sample-org-'||i,'Sample '||lpad(i::text,3,'0'),
 md5('city')::uuid,md5('country-'||(i%2))::uuid,
 case when i%3=0 then 'https://example.com/org.jpg' end,array['advocacy'],i%11=0,
 case when i%13=0 then 'inactive' else 'active' end,
 case when i%17=0 then md5('venue')::uuid end
from generate_series(1,200) i;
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
        subprocess.run(command, input=sql, text=True, check=True, stdout=subprocess.DEVNULL)

        cases = [
            'p_limit=>48', 'p_kind=>\'place\'', 'p_kind=>\'organization\'',
            "p_q=>'Sample 01'", "p_role=>'advocacy'", "p_role=>'missing'",
            "p_country_id=>md5('country-0')::uuid", 'p_limit=>10,p_offset=>30',
            'p_limit=>1000', 'p_limit=>0', 'p_limit=>-1,p_offset=>-1',
            'p_limit=>null,p_offset=>null', 'p_offset=>99999',
        ]

        def snapshot():
            results = []
            for viewer in ('', '00000000-0000-0000-0000-000000000001'):
                for args in cases:
                    query = f"select set_config('request.jwt.claim.sub','{viewer}',false); select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.list_spots({args}) t;"
                    result = subprocess.run(command, input=query, text=True, capture_output=True, check=True)
                    results.append(json.loads(result.stdout.strip().splitlines()[-1]))
            return results

        before = snapshot()
        optimized = list((ROOT / 'supabase/migrations').glob('*_spots_list_page_before_hydration.sql'))
        assert len(optimized) == 1
        subprocess.run(command, input=optimized[0].read_text(), text=True, check=True, stdout=subprocess.DEVNULL)
        assert snapshot() == before, 'optimized directory changed rows, order, totals or visibility'
        # Chronological rebuilds apply the legacy list after the MCP timestamp.
        legacy = ROOT / 'supabase/migrations/99991796204640_spots_p3_list.sql'
        subprocess.run(command, input=legacy.read_text(), text=True, check=True, stdout=subprocess.DEVNULL)
        replay = list((ROOT / 'supabase/migrations').glob('*_spots_list_optimized_replay_order.sql'))
        assert len(replay) == 1
        subprocess.run(command, input=replay[0].read_text(), text=True, check=True, stdout=subprocess.DEVNULL)
        assert snapshot() == before, 'ordered replay changed directory behavior'
        language = subprocess.run(command, input="select lanname from pg_proc p join pg_language l on l.oid=p.prolang where p.oid='api_private.list_spots(text,text,text,uuid,integer,integer)'::regprocedure;", text=True, capture_output=True, check=True)
        assert language.stdout.strip() == 'plpgsql', 'legacy SQL overwrote optimized function'
        subprocess.run(command, input=ASSERTIONS, text=True, check=True, stdout=subprocess.DEVNULL)
        print('PASS: 52 deployment/rebuild parity cases covering order, images, cities, filters, pagination and visibility')
        print('PASS: 26 before/after directory parity cases covering order, images, cities, filters, pagination and visibility')
        print('PASS: spots migrations, collision suffixes, redirects, restored duplicates, index, role/search/pagination filters, anonymous and member visibility, helper grants')
    finally:
        subprocess.run(control + ['-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
