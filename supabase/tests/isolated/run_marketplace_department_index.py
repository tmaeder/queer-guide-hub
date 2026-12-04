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
                'sorts': sum(node['Node Type'] == 'Sort' for node in nodes),
                'indexOnly': any(node['Node Type'] == 'Index Only Scan' for node in nodes)}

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
        boutique_migration, = (ROOT / 'supabase/migrations').glob('*_public_photo_loading_indexes.sql')
        sql("""alter table marketplace_listings add column availability text;
          alter table marketplace_listings add column boutique_score numeric;
          update marketplace_listings set
            boutique_score=case when images='{}' then 1000000 when slug='product-26' then null else substring(slug from '[0-9]+$')::numeric end,
            availability=case when slug='product-26' then null when substring(slug from '[0-9]+$')::int%13=0 then 'out_of_stock'
                              when substring(slug from '[0-9]+$')::int%11=0 then 'preorder' end,
            department=case when department='services' then department else
              (array['apparel','books_art','jewelry','underwear'])[1+(substring(slug from '[0-9]+$')::int/2)%4] end;
          update marketplace_listings set content_rating='suggestive' where slug='product-24';
          drop policy anonymous_active on marketplace_listings;
          create policy anonymous_active on marketplace_listings for select to anon
            using(coalesce(status,'active')='active');
          vacuum analyze marketplace_listings;""")
        public_stock = "status='active' and overview_eligible and content_rating in ('sfw','suggestive') and (availability is null or availability<>'out_of_stock')"
        count_query = f'select count(*) from marketplace_listings where {public_stock}'
        boutique_ordered = f'select id,featured,boutique_score from marketplace_listings where {public_stock} order by featured desc,boutique_score desc nulls last limit 24'
        covers = [f"select id,images from marketplace_listings where status='active' and content_rating='sfw' and images is not null and department='{department}' order by boutique_score desc nulls last limit 8"
                  for department in ['apparel','books_art','jewelry','underwear','services']]
        unchanged_queries = [count_query,boutique_ordered,*covers,
          "select count(*) from marketplace_listings where status='active' and overview_eligible",
          "select count(*) from marketplace_listings where status='active' and overview_eligible and availability='out_of_stock'"]
        sql("""create table image_assets(id int primary key,url text,status text,access_level text,is_flagged boolean,payload text);
          insert into image_assets select i,'https://example.invalid/'||i||'.jpg',
            case when i%7=0 then 'inactive' else 'active' end,
            case when i%11=0 then 'private' else 'public' end,i%13=0,repeat('x',512)
          from generate_series(1,367407)i;
          insert into image_assets values(400000,'https://example.invalid/'||repeat('x',8000),'active','public',false,'long URL');
          insert into image_assets values(400001,'https://example.invalid/2.jpg','active','private',false,'private duplicate');
          alter table image_assets enable row level security;
          create policy visible_assets on image_assets for select to anon using(status='active' and access_level='public' and not is_flagged);
          grant select on image_assets to anon;
          vacuum analyze image_assets;""")
        asset_queries = ["select id from image_assets where status='active' and access_level='public' and is_flagged=false and url="+value+" order by id"
                         for value in ["'https://example.invalid/missing.jpg'","'https://example.invalid/2.jpg'","'https://example.invalid/'||repeat('x',8000)"]]
        before_assets = [sql('set role anon;'+q) for q in asset_queries]
        assert before_assets == ['', '2', '400000'],before_assets
        asset_before = plan(asset_queries[0],'anon')
        before_rows = [sql('set role anon;'+q) for q in unchanged_queries]
        assert len(before_rows[1].splitlines())==24
        assert before_rows[1].splitlines()[0].startswith('00000000-0000-0000-0000-000000000016||22'),before_rows[1]
        assert '|{}' in before_rows[6],before_rows[6]
        count_before = plan(count_query,'anon')
        cover_before = plan(covers[1],'anon')
        patch = boutique_migration.read_text()
        sql(patch)
        asset_after = plan(asset_queries[0],'anon')
        assert before_assets == [sql('set role anon;'+q) for q in asset_queries]
        assert 'image_assets_url_lookup_idx' in asset_after['indexes'],asset_after
        assert asset_after['readBlocks'] < asset_before['readBlocks']/20,(asset_before,asset_after)
        count_after = plan(count_query,'anon')
        cover_after = plan(covers[1],'anon')
        assert before_rows == [sql('set role anon;'+q) for q in unchanged_queries]
        assert 'marketplace_listings_public_instock_boutique_idx' in count_after['indexes'],count_after
        assert count_after['indexOnly'],count_after
        assert 'marketplace_listings_department_cover_score_idx' in cover_after['indexes'],cover_after
        assert cover_after['sorts']==0,cover_after
        assert count_after['readBlocks'] < count_before['readBlocks']/5,(count_before,count_after)
        assert cover_after['readBlocks'] < cover_before['readBlocks']/5,(cover_before,cover_after)
        sql(patch)
        print(json.dumps({'boutiqueCountBefore':count_before,'boutiqueCountAfter':count_after,
                          'coverBefore':cover_before,'coverAfter':cover_after,'unchangedBoutiqueQueries':len(unchanged_queries),'assetBefore':asset_before,'assetAfter':asset_after}))
    finally:
        subprocess.run(control + ['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: cold department plan, unchanged public gates/results, legacy-null status and transactional replay')
print('PASS: anonymous category ordering, nullable sort keys, safe/adult facets, cold index plans and replay')
