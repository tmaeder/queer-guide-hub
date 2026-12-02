#!/usr/bin/env python3
"""Run real indexers, triggers and drain against an isolated PostgreSQL 17 fixture."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991796219881_search_content_coverage.sql'
FIXTURES = Path(__file__).resolve().parent

with tempfile.TemporaryDirectory(prefix='qg-search-coverage-') as temporary:
    data = Path(temporary) / 'data'
    subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--wal-segsize=1'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-l', str(Path(temporary)/'postgres.log'), '-o', f'-k {temporary} -p 55499 -c listen_addresses= -c min_wal_size=2MB -c max_wal_size=16MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'), '-h', temporary, '-p', '55499', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1']
    try:
        migration = MIGRATION.read_text()
        sql = (FIXTURES/'search_coverage_fixture.sql').read_text() + '\nBEGIN;\n' + migration + '\n' + migration
        sql += (FIXTURES/'search_coverage_assertions.sql').read_text() + '\nCOMMIT;\n'
        subprocess.run(command, input=sql, text=True, check=True, stdout=subprocess.DEVNULL)
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: eligibility, SEO separation, safety/privileges, scoped drain, unknown-type preservation, rating/review/hotel/festival lifecycle, rebuild, idempotency')
