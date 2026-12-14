#!/usr/bin/env python3
"""Run publisher identity and case reconciliation regressions in isolated PG."""
import os
from pathlib import Path
import socket
import subprocess
import tempfile

PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
FIXTURES = ['review_publisher_venue_references.sql', 'review_festival_occurrence_duplicates.sql', 'review_completed_source_cases.sql', 'review_independent_organization_links.sql', 'review_worklist_refresh_isolation.sql', 'review_summary_shared_snapshot.sql']
with tempfile.TemporaryDirectory(prefix='qg-publisher-venue-') as tmp:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o', f'-k {tmp} -p {port} -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        for fixture in FIXTURES:
            result = subprocess.run([str(PG / 'psql'), '-X', '-q', '-h', tmp, '-p', str(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', str(Path(__file__).with_name(fixture))], capture_output=True, text=True)
            if result.returncode:
                raise AssertionError(result.stderr)
            print(result.stderr.strip())
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
