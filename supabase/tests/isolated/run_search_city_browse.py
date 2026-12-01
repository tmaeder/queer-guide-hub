#!/usr/bin/env python3
"""Check actual migration semantics and indexed plans in disposable PostgreSQL."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/20261201212442_search_city_browse_indexed_paths.sql'
FIXTURES = Path(__file__).resolve().parent
assertions = """
do $check$
begin
 if exists(select 1 from baseline b where b.result is distinct from
   api_private.search_hybrid(p_query=>b.query,p_filters=>b.filters)) then
   raise exception 'City query results changed';
 end if;
 if exists(select proconfig,prosecdef from original_metadata except
   select proconfig,prosecdef from pg_proc where
   oid='api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure) then
   raise exception 'Search security or planner configuration changed';
 end if;
end $check$;
analyze search_documents;
"""
with tempfile.TemporaryDirectory(prefix='qg-search-city-') as temporary:
    data = Path(temporary) / 'data'
    subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--wal-segsize=1'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-l', str(Path(temporary)/'postgres.log'), '-o', f'-k {temporary} -p 55497 -c listen_addresses= -c min_wal_size=2MB -c max_wal_size=16MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'), '-h', temporary, '-p', '55497', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1']
    try:
        migration = MIGRATION.read_text()
        subprocess.run(command, input=(FIXTURES/'search_city_browse_fixture.sql').read_text()+migration+assertions+migration+assertions, text=True, check=True, stdout=subprocess.DEVNULL)
        result = subprocess.run(command, input=(FIXTURES/'search_city_browse_plan.sql').read_text(), text=True, check=True, capture_output=True)
        plan = json.loads(result.stdout)[0]['Plan']
        nodes = []
        def walk(node):
            nodes.append(node)
            for child in node.get('Plans', []):
                walk(child)
        walk(plan)
        assert any(node.get('Index Name') == 'search_documents_lower_city_idx' and node.get('Actual Loops', 0) > 0 for node in nodes), 'City branch ignored expression index'
        assert not any(node.get('Node Type') == 'Seq Scan' and node.get('Actual Rows', 0) > 1000 and node.get('Actual Loops', 0) > 0 for node in nodes), 'City search scanned unrelated rows'
        # Refuse to patch an unexpected future function body rather than overwrite it.
        unexpected = """set search_path=public,extensions;do $$declare d text;begin
          select pg_get_functiondef('api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure) into d;
          execute replace(d,'lower(sd.city)=p.boost_city','lower(sd.city) = p.boost_city');end$$;"""
        subprocess.run(command, input=unexpected, text=True, check=True, stdout=subprocess.DEVNULL)
        refused = subprocess.run(command, input=migration, text=True, capture_output=True)
        assert refused.returncode != 0 and 'Expected exactly one city browse branch' in refused.stderr
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: 11 city/browse result cases, preserved security/planner settings, idempotency, real indexed plan, refusal of unexpected function bodies')
