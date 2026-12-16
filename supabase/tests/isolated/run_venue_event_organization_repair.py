#!/usr/bin/env python3
"""Exercise deployed entity guards and data repair in disposable PostgreSQL."""
import os
import re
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
setup, reviewed_assertions = sql.split('-- APPLY REVIEWED MIGRATION HERE --')
reviewed_assertions, remaining = reviewed_assertions.split('-- SETUP REMAINING REVIEW HERE --')
remaining_setup, remaining_assertions = remaining.split('-- APPLY REMAINING MIGRATION HERE --')
reviewed = next(MIGRATIONS.glob('*_reviewed_directory_entity_repair.sql')).read_text()
# Replace only the production evidence manifest; execute the exact repair body.
reviewed, replacements = re.subn(r'\$reviewed\$.*?\$reviewed\$::jsonb',
    '(select jsonb_agg(manifest) from reviewed_fixture_manifest)', reviewed, flags=re.S)
assert replacements == 1
sql = (setup + '\nbegin;\n' + reviewed + '\ncommit;\n' + reviewed_assertions
       + '\ncreate table reviewed_replay_before as select id,to_jsonb(v) row_data from venues v;\nbegin;\n'
       + reviewed + '\ncommit;\n'
       + "do $replay$begin assert not exists(select 1 from venues v join reviewed_replay_before b using(id) "
         "where to_jsonb(v) is distinct from b.row_data),'Replay changed venue decisions';end $replay$;")
remaining = next(MIGRATIONS.glob('*_remaining_directory_listing_repair.sql')).read_text()
remaining, replacements = re.subn(r'\$reviewed\$.*?\$reviewed\$::jsonb',
    '(select jsonb_agg(manifest) from remaining_fixture_manifest)', remaining, flags=re.S)
assert replacements == 1
sql += (remaining_setup + '\nbegin;\n' + remaining + '\ncommit;\n' + remaining_assertions
        + '\ncreate table remaining_replay_before as select id,to_jsonb(v) row_data from venues v;\nbegin;\n'
        + remaining + '\ncommit;\n'
        + "do $replay$begin assert not exists(select 1 from venues v join remaining_replay_before b using(id) "
          "where to_jsonb(v) is distinct from b.row_data),'Follow-up replay changed venue decisions';end $replay$;")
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
        print('PASS: reviewed identities, aliases, geography, physical facilities, stale/conflicting captures, dated events, primary/link guards, restoration and replay')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'],
                       check=True, stdout=subprocess.DEVNULL)
