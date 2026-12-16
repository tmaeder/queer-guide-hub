#!/usr/bin/env python3
"""Exercise deployed entity guards and data repair in disposable PostgreSQL."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS = ROOT / 'supabase/migrations'
fixture = (ROOT / 'supabase/tests/venue_event_organization_repair.sql').read_text()
schema, assertions = fixture.split('-- APPLY MIGRATIONS HERE --')
sql = schema + '\nbegin;\n' + '\n'.join(
    next(MIGRATIONS.glob('*_' + name + '.sql')).read_text() for name in (
        'venue_event_organization_identity_guard', 'venue_event_organization_records_repair',
    )
) + '\ncommit;\n' + assertions
with tempfile.TemporaryDirectory(prefix='qg-entity-repair-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
                   check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'),
                    '-o', f'-k {tmp} -p 55492 -c listen_addresses=', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    try:
        subprocess.run([str(PG / 'psql'), '-X', '-h', tmp, '-p', '55492', '-d', 'postgres',
                        '-v', 'ON_ERROR_STOP=1'], input=sql, text=True, check=True,
                       stdout=subprocess.DEVNULL)
        print('PASS: organization identity preservation, party routing, real facilities, conflicting sources, staging bypasses and event link drift')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'],
                       check=True, stdout=subprocess.DEVNULL)
