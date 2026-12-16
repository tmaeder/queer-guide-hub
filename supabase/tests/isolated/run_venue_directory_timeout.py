#!/usr/bin/env python3
"""Check exact ranked results, security and browse plans in disposable Postgres."""
import ast
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATIONS = ROOT / 'supabase/migrations'
patch, = MIGRATIONS.glob('*_venue_directory_timeout.sql')
identity_patch, = MIGRATIONS.glob('*_venues_ranked_live_identity.sql')
# Reuse the established null/tie/filter fixture without starting its test cluster.
fixture = ast.parse((Path(__file__).with_name('run_public_browse_timeouts.py')).read_text())
schema = next(ast.literal_eval(n.value) for n in fixture.body
              if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'schema' for t in n.targets))
schema = schema[:schema.index('create table tag_categories')]
source = (MIGRATIONS / '99991796404292_public_browse_query_timeouts.sql').read_text()
function = re.search(r'create or replace function api_private\.rpc_venues_ranked\([\s\S]+?\$function\$;', source, re.I).group()
function = function.replace('p_offset integer DEFAULT 0)', 'p_offset integer DEFAULT 0, p_with_total boolean DEFAULT true)')
function = function.replace('begin\n  select count(*) into v_total', 'begin\n  if p_with_total then\n  select count(*) into v_total')
function = function.replace('\n\n  return query', '\n  end if;\n\n  return query')
signature = '(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'

with tempfile.TemporaryDirectory(prefix='qg-venue-timeout-') as directory:
    data = Path(directory) / 'db'
    subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'), '-D', str(data), '-l', directory+'/pg.log']
    subprocess.run(control+['-o', f'-k {directory} -p 55497 -c listen_addresses= -c fsync=off', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'), '-h', directory, '-p', '55497', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1']

    def sql(statement):
        result = subprocess.run(command, input=statement, text=True, capture_output=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    try:
        sql('create schema extensions; create extension pg_trgm with schema extensions;' + schema + """
          alter table venues add column review_status text default 'approved';
          update venues set data_source='fixture' where data_source is null;
          update venues set is_featured=true,verified=true,created_at=now()-interval '600 days'
            where category='bar' and safety_gated is not true and name ~ '^Venue [1-9][0-9]$';
          update venues set is_featured=true,verified=false,created_at=now() where name='Venue 11';
          update venues set is_featured=false,verified=true,created_at=now() where name='Venue 13';
          alter table venues enable row level security;
          create policy public_venues on venues for select using(not safety_gated or (select auth.uid()) is not null);
          grant usage on schema public,api_private,auth to anon,authenticated;
          grant select on all tables in schema public to anon,authenticated;
        """ + function + """
          create function public.rpc_venues_ranked(uuid default null,numeric default null,numeric default null,
            jsonb default '{}',text default 'relevance',integer default 24,integer default 0,boolean default true)
          returns table(venue jsonb,score numeric,distance_m numeric,total_count bigint)
          language sql stable set search_path='' as $$select * from api_private.rpc_venues_ranked($1,$2,$3,$4,$5,$6,$7,$8)$$;
        """)
        sql((MIGRATIONS / '99991796676082_venues_ranked_topn_shortcut.sql').read_text())
        sql('begin;'+identity_patch.read_text()+'commit;')
        # Archived featured rows must not activate a shortcut that drops live alternatives.
        sql("update venues set review_status='archived' where is_featured and verified")
        baseline = sql(f"select pg_get_functiondef('api_private.rpc_venues_ranked{signature}'::regprocedure)")
        sql(baseline.replace('api_private.rpc_venues_ranked(', 'api_private.venues_ranked_before(', 1))
        security_query = f"select prosecdef,array_remove(proconfig,'plan_cache_mode=force_custom_plan'),proacl,provolatile,proowner from pg_proc where oid='api_private.rpc_venues_ranked{signature}'::regprocedure"
        security = sql(security_query)
        sql("""create table fixture_ddl_budgets(statement_budget text,lock_budget text);
          create function fixture_record_ddl_budget() returns event_trigger language plpgsql as $$begin
            insert into fixture_ddl_budgets values(current_setting('statement_timeout'),current_setting('lock_timeout'));
          end$$;
          create event trigger fixture_ddl_budget on ddl_command_start when tag in ('CREATE INDEX')
            execute function fixture_record_ddl_budget();
        """)
        restored_budget = sql("set statement_timeout='2min'; set lock_timeout='0';" + patch.read_text()
                              + "select current_setting('statement_timeout'),current_setting('lock_timeout')")
        assert restored_budget == '2min|0', 'DDL budget leaked into session'
        assert sql("select count(*)=5 and bool_and(statement_budget='10min' and lock_budget='5s') from fixture_ddl_budgets") == 't', 'Index builds did not receive transaction-local DDL limits'
        assert sql(security_query) == security, 'Function security changed'
        assert sql(f"select 'plan_cache_mode=force_custom_plan'=any(proconfig) from pg_proc where oid='api_private.rpc_venues_ranked{signature}'::regprocedure") == 't'
        sql(patch.read_text())  # idempotent
        checks = """
        do $$declare person uuid; sort text; filters jsonb; geo numeric; page int; n int; totals boolean; expected jsonb; actual jsonb;
        begin
          foreach person in array array[null::uuid,md5('user')::uuid] loop
          perform set_config('request.jwt.claim.sub',coalesce(person::text,''),true);
          foreach sort in array array['relevance','featured','created_at','nearest','name'] loop
          foreach filters in array array['{}','{"category":"bar"}','{"category":"club"}',
            '{"category":"missing"}','{"search":"Venue 12"}','{"city":"Berlin"}',
            '{"radiusKm":1}','{"tags":["dance"]}','{"priceLevel":2}']::jsonb[] loop
          foreach geo in array array[null::numeric,52.01] loop
          foreach page in array array[0,7,48,1190] loop
          foreach totals in array array[true,false] loop
            select jsonb_agg(to_jsonb(x)) into expected from api_private.venues_ranked_before(person,geo,13,filters,sort,12,page,totals) with ordinality x;
            select jsonb_agg(to_jsonb(x)) into actual from api_private.rpc_venues_ranked(person,geo,13,filters,sort,12,page,totals) with ordinality x;
            if expected is distinct from actual then raise exception 'Results changed: %, %, %, %, %, %',person,sort,filters,geo,page,totals; end if;
          end loop;end loop;end loop;end loop;end loop;end loop;
          foreach n in array array[0,1,24,null] loop
            select jsonb_agg(to_jsonb(x)) into expected from api_private.venues_ranked_before(p_limit=>n) with ordinality x;
            select jsonb_agg(to_jsonb(x)) into actual from api_private.rpc_venues_ranked(p_limit=>n) with ordinality x;
            if expected is distinct from actual then raise exception 'Null/zero limit changed'; end if;
          end loop;
        end$$;
        """
        sql(checks)
        print('PASS: 1,440 exact result comparisons; limits; totals; security; idempotency')
        # Production-sized, wide catalogue. Assert the fallback uses bounded,
        # ordered index reads, including the anonymous RLS predicate.
        sql("""
          insert into venues select md5('large-'||g||v.id)::uuid,v.name,v.description,v.address,v.city,v.category,
            v.latitude,v.longitude,v.city_id,v.country_id,v.created_at,v.is_featured,v.verified,v.tags,v.target_groups,
            v.amenities,v.services,v.accessibility_attributes,v.price_range,v.data_source,v.duplicate_of_id,
            v.closed_at,v.safety_gated,v.payload,v.review_status from venues v cross join generate_series(1,99)g;
          vacuum analyze venues;
        """)
        for order, index in [('is_featured desc,created_at desc', 'order'), ('name', 'name'),
                             ('category,name', 'category_name'), ('city,name', 'city_name')]:
            plan = json.loads(sql(f"set role anon; explain(analyze,buffers,format json) select * from venues where data_source<>'refuge-restrooms' and review_status<>'archived' and duplicate_of_id is null and closed_at is null order by {order} limit 24"))[0]
            assert f'venues_browse_{index}_idx' in json.dumps(plan), plan
            assert '"Node Type": "Sort"' not in json.dumps(plan), plan
            assert plan['Plan']['Actual Rows'] == 24, plan
        plan = json.loads(sql("explain(analyze,buffers,format json) select id from venues where duplicate_of_id is null and closed_at is null and (name ilike '%Venue 121%' or coalesce(description,'') ilike '%Venue 121%' or coalesce(address,'') ilike '%Venue 121%')"))[0]
        assert 'venues_browse_search_idx' in json.dumps(plan), plan
        print('PASS: 120k-row anonymous text/featured sorts and substring search use matching indexes')
        tuned = sql(f"select pg_get_functiondef('api_private.rpc_venues_ranked{signature}'::regprocedure)")
        sql(tuned.replace('api_private.rpc_venues_ranked(', 'api_private.venues_ranked_generic(', 1))
        sql(f'alter function api_private.venues_ranked_generic{signature} reset plan_cache_mode;')
        plans = []
        for name in ['venues_ranked_generic', 'rpc_venues_ranked']:
            plan = json.loads(sql(f"set plan_cache_mode=force_generic_plan; explain(analyze,buffers,format json) select * from api_private.{name}()"))[0]
            plans.append(plan['Plan'].get('Shared Hit Blocks',0)+plan['Plan'].get('Shared Read Blocks',0))
        assert plans[1] < plans[0] * 0.8, plans
        assert sql("""set plan_cache_mode=force_generic_plan;
          select (select jsonb_agg(to_jsonb(x)) from api_private.venues_ranked_generic() with ordinality x)
            = (select jsonb_agg(to_jsonb(x)) from api_private.rpc_venues_ranked() with ordinality x);
        """) == 't'
        print('PASS: generic caller retains exact results with fewer block accesses:', plans)
    finally:
        subprocess.run(control+['-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
