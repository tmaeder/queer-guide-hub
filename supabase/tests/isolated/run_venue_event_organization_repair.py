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
geo_fixture = (ROOT / 'supabase/tests/directory_organization_geography.sql').read_text()
geo_schema, geo_fixture = geo_fixture.split('-- APPLY LOCATION FUNCTIONS HERE --')
geo_setup, geo_assertions = geo_fixture.split('-- APPLY GEOGRAPHY RECOVERY HERE --')
location_functions = ''
for name, source in (
    ('sync_entity_location_to_organization', '99991791810004_entity_location_country_consistency.sql'),
    ('inherit_primary_entity_location', '99991791810002_entity_location_website_sources.sql'),
):
    location_functions += re.search(
        rf'create or replace function public\.{name}\(\)[\s\S]+?end \$\$;',
        (MIGRATIONS / source).read_text(), re.I).group() + '\n'
recovery = next(MIGRATIONS.glob('*_retired_venue_organization_geography.sql')).read_text()
recovery, replacements = re.subn(r'\$recovery\$.*?\$recovery\$::jsonb',
    '(select jsonb_agg(manifest) from geography_fixture_manifest)', recovery, flags=re.S)
assert replacements == 1
geo_sql = (geo_schema + location_functions + geo_setup + recovery + geo_assertions
    + '\ncreate table geography_replay_before as select id,to_jsonb(o) row_data from organizations o;\n'
    + recovery
    + "do $$begin assert not exists(select 1 from organizations o join geography_replay_before b using(id) "
      "where to_jsonb(o) is distinct from b.row_data),'Geography replay changed records';end$$;")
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
        subprocess.run([str(PG / 'createdb'), '-h', tmp, '-p', '55492', 'geography'], check=True)
        subprocess.run([str(PG / 'psql'), '-X', '-h', tmp, '-p', '55492', '-d', 'geography',
                        '-v', 'ON_ERROR_STOP=1'], input=geo_sql, text=True, check=True,
                       stdout=subprocess.DEVNULL)
        print('PASS: reviewed identities, aliases, physical/source preservation, stale/conflicting captures, dated events, primary/link guards, actual location sync, guarded geography recovery and replay')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'],
                       check=True, stdout=subprocess.DEVNULL)
