#!/usr/bin/env python3
"""Exercise audit redaction and a later transition into safety gating."""
import os
from pathlib import Path
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[3]
PG=Path(os.environ.get('PG_BIN','/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS=ROOT/'supabase/migrations'
base=(MIGRATIONS/'99991797885056_protect_gated_content_location.sql').read_text()
metadata=base[base.index('create function api_private.strip_gated_location_metadata'):base.index('create function api_private.gated_location_snapshot')]
redactor=(MIGRATIONS/'99991798050927_redact_gated_revision_payload_once.sql').read_text()
patch=(MIGRATIONS/'99991798060001_protect_gated_location_audits.sql').read_text()
patch+=(MIGRATIONS/'99991798062001_redact_history_on_gate_transition.sql').read_text()
schema="""
create schema api_private;
create role anon;create role authenticated;create role service_role;
create table venues(id uuid primary key,safety_gated boolean,gated_location_private boolean);
create table events(like venues including all);
create table organizations(like venues including all);
create table hotels(id uuid primary key,safety_gated boolean);
create table content_revisions(source_table text,source_id uuid,before jsonb,after jsonb);
create table entity_location_audit(id bigint,entity_table text,entity_id uuid,before_data jsonb,patch jsonb,source text);
create table venue_coord_fixes(venue_id uuid,old_lat numeric,old_lng numeric,new_lat numeric,new_lng numeric,km_before numeric,mode text);
insert into venues values(md5('public')::uuid,false,false),(md5('gated')::uuid,true,false);
insert into content_revisions values('venues',md5('public')::uuid,
 '{"address":"private","name":"keep","nested":{"longitude":1,"keep":2}}','{"latitude":1,"city_id":"keep"}');
insert into entity_location_audit values(1,'venues',md5('public')::uuid,
 '{"address":"private","name":"keep"}','{"latitude":1,"timezone":"keep"}','keep');
insert into venue_coord_fixes values(md5('public')::uuid,1,2,3,4,5,'keep');
insert into entity_location_audit values(5,'venues',md5('gated')::uuid,
 '{"address":"private","name":"keep"}','{"latitude":1,"timezone":"keep"}','keep');
"""
checks="""
update venues set gated_location_private=true where id=md5('gated')::uuid;
do $$begin
 if (select before_data->>'address' from entity_location_audit where id=5) is distinct from 'private'
 then raise exception 'Privacy flag promotion unexpectedly rewrote unreviewed history';end if;
end$$;
update entity_location_audit set before_data=api_private.redact_gated_revision_payload(before_data),
 patch=api_private.redact_gated_revision_payload(patch) where id=5;

create trigger redact_gated_revision_location before insert or update of before,after on content_revisions for each row execute function api_private.redact_gated_content_revision();
insert into hotels values(md5('hotel')::uuid,true);
insert into content_revisions values('hotels',md5('hotel')::uuid,'{"address":"private","name":"keep","nested":{"keep":2}}','{"latitude":1,"city_id":"keep"}');

do $$begin
 if (select before_data->>'address' from entity_location_audit where id=1) is distinct from 'private'
 then raise exception 'Migration unexpectedly cleaned history';end if;
end$$;
update venues set safety_gated=true where id=md5('public')::uuid;
insert into entity_location_audit values(2,'venues',md5('gated')::uuid,
 '{"address":"private","safety_gated":true,"name":"keep"}','{"longitude":1,"timezone":"keep"}','keep');
insert into entity_location_audit values(3,'venues',md5('missing')::uuid,
 '{"address":"private","safety_gated":true,"name":"keep"}','{"latitude":1,"timezone":"keep"}','keep');
insert into venue_coord_fixes values(md5('gated')::uuid,1,2,3,4,5,'keep');
do $$begin
 if exists(select 1 from entity_location_audit where before_data->>'address' is not null
   or patch->>'latitude' is not null or patch->>'longitude' is not null
   or before_data->>'name' is distinct from 'keep' or patch->>'timezone' is distinct from 'keep' or source<>'keep')
 then raise exception 'Audit redaction lost identity or retained location';end if;
 if exists(select 1 from content_revisions where before->>'address' is not null
   or before#>>'{nested,longitude}' is not null or after->>'latitude' is not null
   or before->>'name'<>'keep' or before#>>'{nested,keep}'<>'2' or after->>'city_id'<>'keep')
 then raise exception 'Gate transition retained revision location';end if;
 if exists(select 1 from venue_coord_fixes where coalesce(old_lat,old_lng,new_lat,new_lng,km_before) is not null or mode<>'keep')
 then raise exception 'Coordinate audit leaked location';end if;
end$$;
insert into venues values(md5('newpublic')::uuid,false,false);
insert into entity_location_audit values(4,'venues',md5('newpublic')::uuid,'{"address":"public"}','{"latitude":1}','keep');
do $$begin
 if (select before_data->>'address' from entity_location_audit where id=4) is distinct from 'public'
 then raise exception 'Public audit changed';end if;
 if has_function_privilege('authenticated','api_private.redact_source_location_history()','execute')
 then raise exception 'Trigger function exposed';end if;
end$$;
"""
with tempfile.TemporaryDirectory(prefix='qg-location-audits-') as temporary:
    root = Path(temporary)
    subprocess.run([str(PG/'initdb'), '-D', str(root/'data'), '-A', 'trust', '-N'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', str(root/'data'), '-l', str(root/'postgres.log'), '-o', f'-h "" -k {root} -p 55454', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG/'psql'), '-Xq', '-h', str(root), '-p', '55454', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
            input=schema+metadata+redactor+patch+checks, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        print('Gated location audit regression passed.')
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', str(root/'data'), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
