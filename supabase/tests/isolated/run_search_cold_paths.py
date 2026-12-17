#!/usr/bin/env python3
"""Exercise production autocomplete SQL and cold-buffer index plans in disposable PG."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migrations = list((ROOT/'supabase/migrations').glob('*_search_autocomplete_precise_trigrams.sql'))
assert len(migrations) == 1
custom = list((ROOT/'supabase/migrations').glob('*_search_autocomplete_custom_plan.sql'))
assert len(custom) == 1
prefix_index = list((ROOT/'supabase/migrations').glob('*_search_autocomplete_prefix_index.sql'))
prefix_function = list((ROOT/'supabase/migrations').glob('*_search_autocomplete_indexed_prefix.sql'))
assert len(prefix_index) == len(prefix_function) == 1
followups = [next((ROOT/'supabase/migrations').glob('*_'+name+'.sql')) for name in ['search_short_fuzzy_covering_indexes','search_autocomplete_bounded_fuzzy','search_venue_city_covering_count']]
old = (ROOT/'supabase/migrations/99991793066862_search_autocomplete_importance_ranking.sql').read_text()
function = old[old.index('create or replace function'):old.index('do $verify$')]
patch = (ROOT/'supabase/migrations/99991793123580_search_autocomplete_featured_city_content_rank.sql').read_text()
patch = patch[patch.index('do $patch$'):patch.index('do $verify$')]
schema = """
create schema extensions;create schema api_private;
create extension pg_trgm with schema extensions;
set search_path=public,extensions;
create table search_documents(entity_id uuid primary key,entity_type text,title text,city text,country text,
 slug text,image_url text,is_featured boolean default false,quality_score numeric,liveness_status text default 'live',
 closed_at timestamptz,start_date timestamptz,end_date timestamptz,safety_gated boolean default false,
 payload text default repeat('x',1024));
create table image_assets(id uuid primary key,optimized_url text,thumbnail_url text,status text,optimization_status text);
create table image_asset_links(entity_id uuid,entity_type text,asset_id uuid,role text,sort_order int);
create index image_asset_links_entity_idx on image_asset_links(entity_type,entity_id);
insert into search_documents(entity_id,entity_type,title,city,country,slug,quality_score)
 select md5(i::text)::uuid,'venue','Community member gathering '||i,'Example','DE','fixture-'||i,i::numeric/100000
 from generate_series(1,60000)i;
insert into search_documents(entity_id,entity_type,title,city,country,slug,is_featured,quality_score)
 select md5('prefix'||i)::uuid,case when i<=3 then 'city' else 'venue' end,
 case when i=1 then 'Berlin' when i=2 then 'Bergen' when i=3 then 'Zürich'
 when i=4 then 'São Paulo café' when i=5 then 'Bär' else 'Berlin venue '||i end,
 'Berlin','DE','prefix-'||i,i<=3,i from generate_series(1,20)i;
insert into search_documents(entity_id,entity_type,title,city,country,slug,quality_score,safety_gated,closed_at,liveness_status)
 values(md5('gated')::uuid,'venue','Berlin secret','Berlin','DE','gated',999999,true,null,'live'),
 (md5('closed')::uuid,'venue','Berlin closed','Berlin','DE','closed',999999,false,now(),'live'),
 (md5('dead')::uuid,'venue','Berlin dead','Berlin','DE','dead',999999,false,null,'dead');
create index search_documents_title_trgm on search_documents using gin(title gin_trgm_ops);
create index search_documents_lower_city_venue on search_documents(lower(city))where entity_type='venue';
analyze search_documents;
"""
cases = """
create table cases(prefix text,types text[],n int,gated boolean);
insert into cases values ('ber',null,5,false),('BER',null,20,false),('be',null,5,false),('ber',array['city'],5,false),
 ('ber',array['venue'],8,false),('Bär',null,5,false),('Zü',null,5,false),('São',null,5,false),
 ('ber%',null,5,false),('%%',null,0,false),('Berlin secret',array['venue'],3,false),('Berlin secret',array['venue'],3,true);
set enable_bitmapscan=off;set enable_indexscan=off;
create table baseline as select 0.3::real threshold,* ,api_private.search_autocomplete(prefix,types,n,now(),gated) result from cases;
do $$declare t real;begin
 foreach t in array array[0::real,0.1::real,0.5::real,1::real,0.000000001::real] loop
 perform set_config('pg_trgm.similarity_threshold',t::text,false);
 insert into baseline select t,prefix,array['city'],n,gated,api_private.search_autocomplete(prefix,array['city'],n,now(),gated) from cases;
 end loop;
 perform set_config('pg_trgm.similarity_threshold','0.3',false);
end$$;
set enable_bitmapscan=on;set enable_indexscan=on;
create table function_before as select prosecdef,proconfig,proacl,proowner,provolatile from pg_proc where oid='api_private.search_autocomplete(text,text[],integer,timestamptz,boolean)'::regprocedure;
"""
checks = """
do $$declare b record;begin
 for b in select * from baseline loop
 perform set_config('pg_trgm.similarity_threshold',b.threshold::text,false);
 if b.result is distinct from api_private.search_autocomplete(b.prefix,b.types,b.n,now(),b.gated)
 then raise exception 'Autocomplete results changed: prefix %, threshold %, expected %, got %',b.prefix,b.threshold,b.result,api_private.search_autocomplete(b.prefix,b.types,b.n,now(),b.gated);end if;
 end loop;
 perform set_config('pg_trgm.similarity_threshold','0.3',false);
 if exists(select * from function_before except select prosecdef,proconfig,proacl,proowner,provolatile from pg_proc where oid='api_private.search_autocomplete(text,text[],integer,timestamptz,boolean)'::regprocedure)
 then raise exception 'Function security contract changed';end if;
 if exists(select 1 from jsonb_array_elements(api_private.search_autocomplete('Berlin secret',array['venue'],20,now(),false))v where v->>'slug'='gated')
 then raise exception 'Gated title leaked';end if;
end$$;
"""
query = "explain(analyze,buffers,format json)select entity_id,title from search_documents where title ilike 'ber%' or title % 'ber';"
with tempfile.TemporaryDirectory(prefix='qg-cold-search-') as tmp:
    data = Path(tmp)/'db'
    subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale','--encoding=UTF8'],check=True,stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'),'-D',str(data),'-l',tmp+'/pg.log']
    subprocess.run(control+['-o',f'-k {tmp} -p 55498 -c listen_addresses= -c shared_buffers=16MB','-w','start'],check=True,stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'),'-h',tmp,'-p','55498','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1']
    def sql(text):
        result = subprocess.run(command,input='set search_path=public,extensions;'+text,text=True,capture_output=True)
        if result.returncode:
            raise AssertionError(result.stderr)
        return result.stdout
    def cold_plan():
        subprocess.run(control+['-m','fast','-w','restart'],check=True,stdout=subprocess.DEVNULL)
        plan = json.loads(sql(query))[0]
        nodes = []
        def walk(node):
            nodes.append(node)
            for child in node.get('Plans',[]):walk(child)
        walk(plan['Plan'])
        return {'ms':plan['Execution Time'],'heapPages':sum(n.get('Exact Heap Blocks',0)for n in nodes),
          'rechecks':sum(n.get('Rows Removed by Index Recheck',0)for n in nodes),
          'indexes':[n['Index Name']for n in nodes if 'Index Name'in n]}
    try:
        sql(schema+function+patch+cases)
        before = cold_plan()
        migration = migrations[0].read_text()+custom[0].read_text()+prefix_index[0].read_text()+prefix_function[0].read_text()+''.join(p.read_text() for p in followups)
        sql(migration+checks+migration+checks)
        query = query.replace("title ilike 'ber%'", "lower(title) like 'ber%'")
        query = query.replace("title % 'ber'", "(cardinality(show_trgm(title)) <= 15 and title % 'ber')")
        after = cold_plan()
        subprocess.run(control+['-m','fast','-w','restart'],check=True,stdout=subprocess.DEVNULL)
        first_function = json.loads(sql("explain(analyze,buffers,format json)select api_private.search_autocomplete('ber',null,5,now(),false);"))[0]
        assert first_function['Execution Time'] < 2500,first_function['Execution Time']
        assert 'search_documents_short_title_trgm_gist' in after['indexes'],after
        assert 'search_documents_title_prefix' in after['indexes'],after
        assert after['rechecks'] < before['rechecks']/4,(before,after)
        assert after['heapPages'] < before['heapPages']/4,(before,after)
        print(json.dumps({'coldBufferGIN':before,'coldBufferGiST':after,'resultCases':72,'coldFunctionMs':first_function['Execution Time']}))
        hybrid_fixture = (ROOT/'supabase/tests/isolated/search_keyword_reuse_fixture.sql').read_text()
        historical = (ROOT/'supabase/migrations/99991793759708_search_hybrid_trigram_gate_and_city_match.sql').read_text()
        start = historical.index('CREATE OR REPLACE FUNCTION api_private.search_hybrid')
        historical = historical[start:historical.index('$function$;',start)+len('$function$;')]
        reuse = next((ROOT/'supabase/migrations').glob('*_search_reuse_keyword_documents.sql')).read_text()+next((ROOT/'supabase/migrations').glob('*_search_plan_resolved_parameters.sql')).read_text()
        sql(hybrid_fixture+historical+(ROOT/'supabase/tests/isolated/search_keyword_reuse_cases.sql').read_text())
        hybrid_checks = (ROOT/'supabase/tests/isolated/search_keyword_reuse_assertions.sql').read_text()
        sql(reuse+hybrid_checks+reuse+hybrid_checks)
        print('PASS: 92 actual hybrid SQL result cases, FTS/fuzzy/vector admission, filters, browse, ranking, paging and unchanged security')
        broad = next((ROOT/'supabase/migrations').glob('*_search_rank_broad_phrases.sql')).read_text()
        sql('begin;' + broad + hybrid_checks + 'rollback;')
        sql("""
insert into search_documents(entity_id, doc_id, entity_type, title, search_tsv, quality_score,
    safety_gated, closed_at)
select md5('broad-' || i)::uuid, 'venue:' || md5('broad-' || i), 'venue',
       case i when 1 then 'Orchid Gathering' when 2 then 'Orchid Gathering Tonight'
         when 3 then 'Orchid Gathering gated' when 4 then 'Orchid Gathering closed'
         else 'Other venue ' || i end,
       to_tsvector('simple', case when i > 4 then repeat('orchid gathering ', 8)
         else 'orchid gathering' end),
       i, i = 3, case when i = 4 then now() end
from generate_series(1, 2100) i;
create table broad_control as select
  api_private.search_hybrid('orchid gathering', p_content_types => array['venue'], p_limit => 3) scoped,
  api_private.search_hybrid('orchid gathering', p_sort => 'trust', p_limit => 3) sorted;
""")
        sql(broad + broad + """
do $$declare result jsonb; paged jsonb; begin
  result := api_private.search_hybrid('orchid gathering', p_limit => 3);
  paged := api_private.search_hybrid('orchid gathering', p_limit => 1, p_offset => 1);
  if (result->>'total')::int <> 2098 or (result->'hits'->0->>'title') <> 'Orchid Gathering'
     or (result->'hits'->1->>'title') <> 'Orchid Gathering Tonight'
     or paged->'hits'->0 is distinct from result->'hits'->1 then
    raise exception 'Broad phrase ranking changed visibility, total, or paging: %', result;
  end if;
  if exists(select 1 from broad_control where scoped is distinct from
      api_private.search_hybrid('orchid gathering', p_content_types => array['venue'], p_limit => 3)
    or sorted is distinct from api_private.search_hybrid('orchid gathering', p_sort => 'trust', p_limit => 3)) then
    raise exception 'Broad phrase ranking changed scoped or explicit-sort results';
  end if;
end$$;
""")
        print('PASS: broad phrase ranking, visible count, paging, and unchanged scoped and sorted search')
    finally:
        subprocess.run(control+['-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: cold-buffer pruning, unchanged production autocomplete results/security, gated filtering and migration idempotency')
