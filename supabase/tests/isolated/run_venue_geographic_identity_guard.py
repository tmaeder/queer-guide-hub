#!/usr/bin/env python3
"""Run geographic venue guard regressions against the deployed migration bodies."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS = ROOT / 'supabase/migrations'

schema = r"""
create schema api_private;
create role anon; create role authenticated; create role service_role;
create function public.normalize_name(text) returns text language sql immutable as
 $$select lower(regexp_replace(coalesce($1,''),'[^[:alnum:]]','','g'))$$;
create table countries(id uuid primary key,name_normalized text);
create table cities(id uuid primary key,name_normalized text);
create table queer_villages(name text,city_id uuid);
create table venues(id uuid primary key,name_normalized text,duplicate_of_id uuid,
 enrichment_status jsonb,review_status text,seo_indexable boolean);
create table venue_sources(venue_id uuid,source_slug text,source_entity_id text,payload jsonb);
create table ingestion_staging(target_table text,source_name text,source_entity_id text,
 raw_data jsonb,normalized_data jsonb,disposition text,ai_validation_status text,
 review_status text,error_message text);
insert into countries values(md5('Austria')::uuid,public.normalize_name('Austria'));
"""

sql = schema + '\nbegin;\n' + '\n'.join(
    (MIGRATIONS / filename).read_text() for filename in (
        '99991797361409_venue_geographic_identity_guard.sql',
        '99991797361879_venue_geographic_staging_evidence.sql',
        '99991797362485_venue_geographic_country_summary.sql',
    )
) + '\ncommit;\n' + (ROOT / 'supabase/tests/venue_geographic_identity_guard.sql').read_text()

with tempfile.TemporaryDirectory(prefix='qg-geographic-venue-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
                   check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'),
                    '-o', f'-k {tmp} -p 55491 -c listen_addresses=', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    try:
        subprocess.run([str(PG / 'psql'), '-X', '-h', tmp, '-p', '55491', '-d', 'postgres',
                        '-v', 'ON_ERROR_STOP=1'], input=sql, text=True, check=True,
                       stdout=subprocess.DEVNULL)
        print('PASS: geographic source classification, staging holds, real venue exceptions, archive guard and restoration')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'],
                       check=True, stdout=subprocess.DEVNULL)
