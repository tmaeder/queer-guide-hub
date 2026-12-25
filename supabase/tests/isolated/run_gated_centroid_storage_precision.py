#!/usr/bin/env python3
"""Reproduce centroid storage rounding and exercise the production privacy validator."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS = ROOT / 'supabase/migrations'
base = (MIGRATIONS / '99991797885056_protect_gated_content_location.sql').read_text()
metadata = base[base.index('create function api_private.strip_gated_location_metadata'):
                base.index('create function api_private.gated_location_snapshot')]
validator = base[base.index('create function api_private.gated_legacy_read_is_safe'):
                 base.index('create policy venues_hide_pending_gated_location')]
patch = (MIGRATIONS / '99991798052602_gated_centroid_storage_precision.sql').read_text()
schema = """
create schema api_private;
create role authenticated;
create table public.cities(id uuid primary key,duplicate_of_id uuid,latitude numeric,longitude numeric);
insert into public.cities values(md5('centroid')::uuid,null,1.123456789123,2.987654321987),
 (md5('zero')::uuid,null,0,0);
create table content_coordinates(city_id uuid,latitude numeric(10,8),longitude numeric(11,8));
insert into content_coordinates select id,latitude::double precision,longitude::double precision
 from public.cities where id=md5('centroid')::uuid;
create table fixture as select to_jsonb(c)||'{"field_provenance":{},"enrichment_status":{}}'::jsonb payload
 from content_coordinates c;
"""
before = """
revoke all on function api_private.gated_legacy_read_is_safe(jsonb) from public;
grant execute on function api_private.gated_legacy_read_is_safe(jsonb) to authenticated;
create table security_before as select proowner,proacl,proconfig,prosecdef,provolatile
 from pg_proc where oid='api_private.gated_legacy_read_is_safe(jsonb)'::regprocedure;
do $$begin
 if api_private.gated_legacy_read_is_safe((select payload from fixture)) then
   raise exception 'Centroid rounding bug not reproduced';
 end if;
end$$;
"""
checks = """
do $$declare value jsonb;begin
 select payload into value from fixture;
 if api_private.gated_legacy_read_is_safe(value) is distinct from true then
   raise exception 'Stored eight-decimal centroid incorrectly rejected';end if;
 if api_private.gated_legacy_read_is_safe(value||'{"address":"private"}') is distinct from false
 or api_private.gated_legacy_read_is_safe(value||'{"city_raw":"private"}') is distinct from false
 or api_private.gated_legacy_read_is_safe(value||'{"enrichment_status":{"location":{"street":"private"}}}') is distinct from false
 or api_private.gated_legacy_read_is_safe(value||'{"field_provenance":{"address":"private"}}') is distinct from false
 then raise exception 'Rounding fix bypassed address or metadata checks';end if;
 if api_private.gated_legacy_read_is_safe(jsonb_set(value,'{latitude}',to_jsonb((value->>'latitude')::numeric+0.000001))) is distinct from false
 or api_private.gated_legacy_read_is_safe(jsonb_set(value,'{longitude}',to_jsonb((value->>'longitude')::numeric+0.000001))) is distinct from false
 then raise exception 'Off-centroid coordinates passed';end if;
 if api_private.gated_legacy_read_is_safe(value||'{"latitude":null,"longitude":null}') is distinct from true
 or api_private.gated_legacy_read_is_safe(value||'{"latitude":null}') is distinct from false then
 raise exception 'Null-coordinate behavior changed';end if;
 if api_private.gated_legacy_read_is_safe(value||jsonb_build_object('city_id',md5('zero')::uuid,'latitude',0,'longitude',0)) is distinct from false
 or api_private.gated_legacy_read_is_safe(value||jsonb_build_object('city_id',md5('missing')::uuid)) is distinct from false then
 raise exception 'Invalid city centroid passed';end if;
 update public.cities set duplicate_of_id=md5('zero')::uuid where id=md5('centroid')::uuid;
 if api_private.gated_legacy_read_is_safe(value) is distinct from false then
 raise exception 'Duplicate city centroid passed';end if;
 if exists(select proowner,proacl,proconfig,prosecdef,provolatile from security_before
   except select proowner,proacl,proconfig,prosecdef,provolatile from pg_proc
   where oid='api_private.gated_legacy_read_is_safe(jsonb)'::regprocedure) then
 raise exception 'Function permissions or security configuration changed';end if;
end$$;
"""
with tempfile.TemporaryDirectory(prefix='qg-gated-centroid-') as temporary:
    root = Path(temporary)
    subprocess.run([str(PG/'initdb'), '-D', str(root/'data'), '-A', 'trust', '-N'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', str(root/'data'), '-l', str(root/'postgres.log'), '-o', f'-h "" -k {root} -p 55453', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        result = subprocess.run([str(PG/'psql'), '-Xq', '-h', str(root), '-p', '55453', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
            input=schema+metadata+validator+before+patch+checks, text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        print('Gated centroid storage precision regression passed.')
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', str(root/'data'), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
