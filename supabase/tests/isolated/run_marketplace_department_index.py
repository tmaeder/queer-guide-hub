#!/usr/bin/env python3
"""Verify ordered public department reads in disposable PostgreSQL."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migrations = list((ROOT / 'supabase/migrations').glob('*_marketplace_department_crawl_index.sql'))
assert len(migrations) == 1
predicate = """slug is not null and (status is null or status = 'active')
  and duplicate_of_id is null and content_rating in ('sfw','suggestive')
  and images is not null and images <> '{}' and price is not null and department = 'services'"""
query = f"select slug,title,status from public.marketplace_listings where {predicate} order by id,slug limit 60"
schema = """
create table public.marketplace_listings (
  id uuid primary key, slug text, title text, status text, duplicate_of_id uuid,
  content_rating text, images text[], price numeric, department text, payload text
);
create index marketplace_active_department on public.marketplace_listings(department) where status='active';
insert into public.marketplace_listings
select lpad(to_hex(i),32,'0')::uuid,'product-'||i,'Product '||i,
  case when i%2=0 then 'active' end,null,'sfw',array['image'],1,
  case when i>100000 then 'services' else 'apparel' end,repeat('x',512)
from generate_series(1,100080) i;
insert into public.marketplace_listings
select lpad(to_hex(100080+i),32,'0')::uuid,
  case when i<>1 then 'excluded-'||i end,'Excluded',
  case when i=2 then 'inactive' else 'active' end,
  case when i=3 then md5('duplicate')::uuid end,
  case when i=4 then 'explicit' else 'sfw' end,
  case when i=5 then null when i=6 then '{}'::text[] else array['image'] end,
  case when i<>7 then 1 end,'services',repeat('x',512)
from generate_series(1,7) i;
analyze public.marketplace_listings;
"""

with tempfile.TemporaryDirectory(prefix='qg-department-index-') as directory:
    data = Path(directory) / 'db'
    subprocess.run([str(PG / 'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    control = [str(PG / 'pg_ctl'), '-D', str(data), '-l', directory + '/pg.log']
    subprocess.run(control + ['-o', f'-k {directory} -p 55498 -c listen_addresses= -c shared_buffers=16MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG / 'psql'), '-h', directory, '-p', '55498', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1']

    def sql(statement):
        result = subprocess.run(command, input=statement, text=True, capture_output=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    def plan():
        subprocess.run(control + ['-m', 'fast', '-w', 'restart'], check=True, stdout=subprocess.DEVNULL)
        result = json.loads(sql('explain (analyze,buffers,format json) ' + query))[0]
        nodes = []

        def visit(node):
            nodes.append(node)
            for child in node.get('Plans', []):
                visit(child)

        visit(result['Plan'])
        return {'ms': result['Execution Time'], 'readBlocks': result['Plan'].get('Shared Read Blocks', 0),
                'filtered': sum(node.get('Rows Removed by Filter', 0) * node.get('Actual Loops', 1) for node in nodes),
                'indexes': [node['Index Name'] for node in nodes if 'Index Name' in node]}

    try:
        sql(schema)
        baseline = sql(query)
        assert sql(f'select count(*) from public.marketplace_listings where {predicate}') == '80'
        assert len(baseline.splitlines()) == 60
        assert sum(line.endswith('|active') for line in baseline.splitlines()) == 30
        before = plan()
        migration = migrations[0].read_text()
        sql('begin;' + migration + 'commit;')
        after = plan()
        assert sql(query) == baseline
        assert 'marketplace_listings_department_id_idx' in after['indexes'], after
        assert before['filtered'] >= 100000, before
        assert after['filtered'] < 100, after
        assert after['readBlocks'] < before['readBlocks'] / 10, (before, after)
        sql('begin;' + migration + 'commit;')
        assert sql("select indisvalid and indisready from pg_index where indexrelid='public.marketplace_listings_department_id_idx'::regclass") == 't'
        print(json.dumps({'before': before, 'after': after, 'unchangedResults': 60, 'legacyNullResults': 30}))
    finally:
        subprocess.run(control + ['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: cold department plan, unchanged public gates/results, legacy-null status and transactional replay')
