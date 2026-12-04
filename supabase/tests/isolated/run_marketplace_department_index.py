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
category_migrations = list((ROOT / 'supabase/migrations').glob('*_marketplace_category_photo_loading_indexes.sql'))
assert len(category_migrations) == 1
predicate = """slug is not null and (status is null or status = 'active')
  and duplicate_of_id is null and content_rating in ('sfw','suggestive')
  and images is not null and images <> '{}' and price is not null and department = 'services'"""
query = f"select slug,title,status from public.marketplace_listings where {predicate} order by id,slug limit 60"
schema = """
create table public.marketplace_listings (
  id uuid primary key, slug text, title text, status text, duplicate_of_id uuid,
  content_rating text, images text[], price numeric, department text, payload text,
  overview_eligible boolean default true, featured boolean default false,
  created_at timestamptz default '2026-01-01', subcategory_group text default 'tops',
  subcategory_fine text default 'shirts'
);
create index marketplace_active_department on public.marketplace_listings(department) where status='active';
insert into public.marketplace_listings
select lpad(to_hex(i),32,'0')::uuid,'product-'||i,'Product '||i,
  case when i%2=0 then 'active' end,null,
  case when i<=100000 and i%5=0 then 'explicit' else 'sfw' end,array['image'],1,
  case when i>100000 then 'services' else 'apparel' end,repeat('x',512),
  i>100000 or i%7<>0,case when i=22 then null else i%3=0 end,
  case when i=26 then null else '2026-01-01'::timestamptz+i*interval '1 second' end,
  case when i%3=0 then 'tops' when i%3=1 then 'bottoms' else 'other' end,
  case when i%3=0 then 'shirts' else 'trousers' end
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

    def plan(statement=query, role=None):
        subprocess.run(control + ['-m', 'fast', '-w', 'restart'], check=True, stdout=subprocess.DEVNULL)
        result = json.loads(sql((f'set role {role};' if role else '') + 'explain (analyze,buffers,format json) ' + statement))[0]
        nodes = []

        def visit(node):
            nodes.append(node)
            for child in node.get('Plans', []):
                visit(child)

        visit(result['Plan'])
        return {'ms': result['Execution Time'], 'readBlocks': result['Plan'].get('Shared Read Blocks', 0),
                'filtered': sum(node.get('Rows Removed by Filter', 0) * node.get('Actual Loops', 1) for node in nodes),
                'indexes': [node['Index Name'] for node in nodes if 'Index Name' in node],
                'sorts': sum(node['Node Type'] == 'Sort' for node in nodes)}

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

        sql("""create role anon nologin;
          grant usage on schema public to anon;
          grant select on public.marketplace_listings to anon;
          alter table public.marketplace_listings enable row level security;
          create policy anonymous_active on public.marketplace_listings for select to anon using(status='active');
        """)
        public_category = "status='active' and overview_eligible and department='apparel'"
        safe = public_category + " and content_rating in ('sfw','suggestive')"
        ordered = f"select id,title,images from public.marketplace_listings where {safe} order by featured desc,created_at desc limit 24"
        adult_ordered = f"select id,title,images from public.marketplace_listings where {public_category} order by featured desc,created_at desc limit 24"
        null_dates = f"select id from public.marketplace_listings where {safe} and featured=false order by created_at desc limit 3"
        category_queries = [ordered, adult_ordered, null_dates]
        facets = []
        for department in [" and department='apparel'", '']:
            for rating in [" and content_rating in ('sfw','suggestive')", '']:
                base = "status='active' and overview_eligible" + department + rating
                facets.append(f"select subcategory_group,count(*) from public.marketplace_listings where {base} and subcategory_group is not null and subcategory_group<>'other' group by subcategory_group order by count(*) desc,subcategory_group")
                for group in [" and subcategory_group='tops'", '']:
                    facets.append(f"select subcategory_fine,count(*) from public.marketplace_listings where {base}{group} and subcategory_fine is not null group by subcategory_fine order by count(*) desc,subcategory_fine")
        baseline_categories = [sql('set role anon;' + statement) for statement in category_queries]
        baseline_facets = [sql(statement) for statement in facets]
        assert baseline_categories[0].splitlines()[0].startswith('00000000-0000-0000-0000-000000000016|'), baseline_categories[0]
        assert baseline_categories[2].splitlines()[0] == '00000000-0000-0000-0000-00000000001a'
        category_before = plan(ordered, 'anon')
        facet_before = plan(facets[0])
        category_migration = category_migrations[0].read_text()
        sql('begin;' + category_migration + 'commit;')
        sql('vacuum analyze public.marketplace_listings;')
        category_after = plan(ordered, 'anon')
        facet_after = plan(facets[0])
        assert [sql('set role anon;' + statement) for statement in category_queries] == baseline_categories
        assert [sql(statement) for statement in facets] == baseline_facets
        assert 'marketplace_listings_category_recent_idx' in category_after['indexes'], category_after
        assert category_after['sorts'] == 0, category_after
        assert category_after['readBlocks'] < category_before['readBlocks'] / 10, (category_before, category_after)
        assert 'marketplace_listings_category_facets_idx' in facet_after['indexes'], facet_after
        assert facet_after['readBlocks'] < facet_before['readBlocks'] / 10, (facet_before, facet_after)
        sql('begin;' + category_migration + 'commit;')
        assert sql("select bool_and(indisvalid and indisready) from pg_index where indexrelid in ('public.marketplace_listings_category_recent_idx'::regclass,'public.marketplace_listings_category_facets_idx'::regclass)") == 't'
        print(json.dumps({'categoryBefore': category_before, 'categoryAfter': category_after,
                          'facetBefore': facet_before, 'facetAfter': facet_after,
                          'unchangedCategoryQueries': len(category_queries), 'unchangedFacetQueries': len(facets)}))
    finally:
        subprocess.run(control + ['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: cold department plan, unchanged public gates/results, legacy-null status and transactional replay')
print('PASS: anonymous category ordering, nullable sort keys, safe/adult facets, cold index plans and replay')
