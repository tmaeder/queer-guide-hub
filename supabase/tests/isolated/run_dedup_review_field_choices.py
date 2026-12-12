#!/usr/bin/env python3
"""Exercise field choices and real gap audit restoration in disposable PostgreSQL."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]


def binary(name):
    found = str(Path(os.environ['PG_BINDIR']) / name) if os.environ.get('PG_BINDIR') else shutil.which(name)
    if not found:
        raise SystemExit(f'{name} missing; set PG_BINDIR')
    return found


schema = """
create role anon; create role authenticated; create role service_role;
create schema api_private;
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_setting('test.admin',true) is distinct from 'true' then raise exception 'admin only' using errcode='42501'; end if;
end$$;
create table venues(id uuid primary key,name text,address text,description text,website text,phone text,latitude numeric,longitude numeric,duplicate_of_id uuid,updated_at timestamptz default now());
create table dedup_review_queue(id uuid primary key,entity_type text,keep_id uuid,drop_id uuid,status text default 'open',merge_audit_id uuid);
create table venue_merge_audit(id uuid primary key default gen_random_uuid(),entity_type text,keep_id uuid,drop_id uuid,details jsonb default '{}',undone_at timestamptz);
create table city_merge_audit(like venue_merge_audit including all);
create table entity_merge_audit(like venue_merge_audit including all);
create function api_private.approve_dedup_review(p_id uuid,p_keep_id uuid default null) returns jsonb language plpgsql set search_path=public as $$
declare q record; ka uuid; kb uuid; audit_id uuid;
begin
 perform assert_admin_or_internal();
 select * into strict q from dedup_review_queue where id=p_id and status='open' for update;
 ka:=coalesce(p_keep_id,q.keep_id); kb:=case when ka=q.keep_id then q.drop_id else q.keep_id end;
 update venues set duplicate_of_id=ka where id=kb;
 insert into venue_merge_audit(entity_type,keep_id,drop_id) values('venue',ka,kb) returning id into audit_id;
 update dedup_review_queue set status='approved',merge_audit_id=audit_id where id=p_id;
 return jsonb_build_object('audit_id',audit_id,'keep_id',ka);
end$$;
create function public.approve_dedup_review(p_id uuid,p_keep_id uuid default null) returns jsonb language sql as $$select api_private.approve_dedup_review(p_id,p_keep_id)$$;
create function api_private.triage_action(p_item_id uuid,p_queue_type text,p_action text,p_user_id uuid default null,p_notes text default null,p_canned_slug text default null,p_notify boolean default true,p_confirm boolean default false,p_payload jsonb default null)
returns jsonb language plpgsql set search_path=public as $$declare v_keep uuid;begin
 if p_action='approve' then
 v_keep:=nullif(p_payload->>'keep_id','')::uuid;
 PERFORM approve_dedup_review(p_item_id, v_keep);
 end if;
 return '{"ok":true}';
end$$;
set test.admin='true';
"""
policy = (ROOT / 'supabase/migrations/99991792121194_merge_gap_policy.sql').read_text()
policy = policy.split('-- Admin preview for both proposed merges')[0]
migrations = list((ROOT / 'supabase/migrations').glob('*_dedup_review_field_choices.sql'))
assert len(migrations) == 1
sql = schema + policy + migrations[0].read_text() + (Path(__file__).parent / 'dedup_review_field_choices.sql').read_text()
with tempfile.TemporaryDirectory(prefix='qg-merge-fields-', dir='/tmp') as tmp:
    data = Path(tmp) / 'data'
    subprocess.run([binary('initdb'), '-D', str(data), '-A', 'trust', '--no-locale'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([binary('pg_ctl'), '-D', str(data), '-l', str(Path(tmp) / 'postgres.log'),
                    '-o', f'-k {tmp} -p 55509 -c listen_addresses= -c min_wal_size=32MB -c max_wal_size=64MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        subprocess.run([binary('psql'), '-h', tmp, '-p', '55509', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=sql, text=True, check=True)
    finally:
        subprocess.run([binary('pg_ctl'), '-D', str(data), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
