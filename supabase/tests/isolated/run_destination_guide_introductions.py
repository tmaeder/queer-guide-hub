#!/usr/bin/env python3
"""Check the exact ten-row editorial repair and concurrent-edit exclusions."""
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migration = next((ROOT / 'supabase/migrations').glob('*_destination_guide_introductions.sql')).read_text()
seed = json.loads(migration.split('$guides$')[1])
assert len(seed) == len({r['id'] for r in seed}) == len({r['slug'] for r in seed}) == 10
rows = []
for s in seed:
    assert hashlib.md5(s['old_description'].encode()).hexdigest() == s['old_hash']
    rows.append(dict(id=s['id'], slug=s['slug'], description=s['old_description'],
        editorial_hook=s['old_hook'], description_i18n={'fr': 'Texte conservé', 'en': s['old_description']},
        field_provenance={'description': {'value': 'Previous evidence', 'source': 'prior-source'}},
        seo_indexable=True, duplicate_of_id=None, shell_status='real', updated_at='2026-01-01', marker=s['slug']))
changes = [dict(id='00000000-0000-0000-0000-000000000001'), dict(slug='namesake'),
    dict(description='Concurrent editorial change'), dict(editorial_hook='Concurrent hook change'),
    dict(seo_indexable=False), dict(duplicate_of_id='00000000-0000-0000-0000-000000000002'),
    dict(shell_status='ghost'), dict(shell_status='merged')]
for i, change in enumerate(changes):
    row = copy.deepcopy(rows[0]); row.update(change); row['marker'] = f'control-{i}'; rows.append(row)

with tempfile.TemporaryDirectory(prefix='qg-destination-guides-') as directory:
    data = Path(directory) / 'db'
    subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'), '-D', str(data), '-l', directory+'/pg.log']
    subprocess.run(control+['-o', f'-k {directory} -p 55497 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    def sql(q):
        r = subprocess.run([str(PG/'psql'), '-h', directory, '-p', '55497', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], input=q, text=True, capture_output=True)
        assert r.returncode == 0, r.stderr
        return r.stdout.strip()
    def snapshot():
        return json.loads(sql('select jsonb_agg(to_jsonb(c) order by marker) from public.cities c'))
    try:
        columns = 'id uuid,slug text,description text,editorial_hook text,description_i18n jsonb,field_provenance jsonb,seo_indexable boolean,duplicate_of_id uuid,shell_status text,updated_at timestamptz,marker text'
        sql(f'create table public.cities ({columns});')
        sql('insert into public.cities select * from jsonb_to_recordset($rows$'+json.dumps(rows)+'$rows$::jsonb) as r('+columns+');')
        before = snapshot()
        sql('begin;'+migration+'commit;')
        after = snapshot()
        controls = lambda values: [r for r in values if r['marker'].startswith('control-')]
        assert controls(before) == controls(after), 'Concurrent/hidden/namesake rows changed'
        for s in seed:
            row = next(r for r in after if r['marker'] == s['slug'])
            assert row['description'] == s['description'] and row['editorial_hook'] == s['hook']
            assert row['description_i18n'] == {'fr': 'Texte conservé', 'en': s['description']}
            proof = row['field_provenance']['description']
            assert proof['value'] == s['description'] and proof['source_urls'] == s['sources']
            assert proof['previous']['value'] == s['old_description']
            assert proof['previous']['provenance']['source'] == 'prior-source'
            assert row['seo_indexable'] is True
        sql('begin;'+migration+'commit;')
        assert snapshot() == after, 'Replay changed rows'
        print('PASS: ten exact subjects, eight negative controls, prior provenance, translations and replay')
    finally:
        subprocess.run(control+['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
