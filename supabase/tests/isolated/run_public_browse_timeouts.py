#!/usr/bin/env python3
"""Preserve public browse results/security while removing repeated wide work."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migration, = (ROOT / 'supabase/migrations').glob('*_public_browse_query_timeouts.sql')
baseline = (ROOT / 'supabase/migrations/00000000000000_baseline.sql').read_text()
tree = re.search(r'CREATE OR REPLACE FUNCTION "public"\."get_category_tree"[\s\S]+?\$\$;', baseline).group()
venue_source = (ROOT / 'supabase/migrations/99991790194000_city_relationship_integrity.sql').read_text()
venue = re.search(r'create or replace function public\.rpc_venues_ranked\([\s\S]+?\$function\$;', venue_source, re.I).group()
venue = venue.replace('public.rpc_venues_ranked(', 'api_private.rpc_venues_ranked(', 1)
schema = """
create schema auth; create schema api_private;
create role anon nologin; create role authenticated nologin;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.immutable_unaccent(text) returns text language sql immutable as $$select translate($1,'éü','eu')$$;
create table profiles(user_id uuid,discovery_profile jsonb);
create table venue_checkins(user_id uuid,venue_id uuid);
create table venues(
 id uuid primary key,name text,description text,address text,city text,category text,
 latitude numeric,longitude numeric,city_id uuid,country_id uuid,created_at timestamptz,
 is_featured boolean,verified boolean,tags text[],target_groups text[],amenities text[],
 services text[],accessibility_attributes text[],price_range int,data_source text,
 duplicate_of_id uuid,closed_at timestamptz,safety_gated boolean,payload text
);
insert into venues
select md5(i::text)::uuid,case when i%17<>0 then 'Venue '||i end,
 'Description '||i,'Address '||i,case when i%4=0 then 'Bérlin' when i%4=1 then 'Berlin' else 'Rome' end,
 case when i%2=0 then 'bar' else 'club' end,
 case when i%11<>0 then 52+i%10/100.0 end,case when i%13<>0 then 13+i%10/100.0 end,
 case when i%3<>0 then md5('city-'||(i%2))::uuid end,md5('country-'||(i%2))::uuid,
 case when i%19<>0 then now()-((i%400)||' days')::interval end,
 case when i%23<>0 then i%7=0 end,case when i%29<>0 then i%5=0 end,
 array[case when i%2=0 then 'dance' else 'music' end],array['queer'],array['wifi'],array['food'],array['step-free'],
 i%4,case when i%37=0 then 'refuge-restrooms' end,
 case when i%41=0 then md5('duplicate')::uuid end,case when i%43=0 then now() end,
 case when i%31<>0 then i%3=0 end,repeat(md5(i::text),64)
from generate_series(1,1200)i;
insert into profiles values(md5('user')::uuid,'{"categories":["bar"],"tags":["dance"],"target_groups":["queer"]}');
insert into venue_checkins select md5('user')::uuid,id from venues where category='bar' limit 5;
create table tag_categories(id uuid primary key,parent_id uuid,level int,name text,slug text,
 sort_order int,description text,color text);
create table unified_tags(id uuid primary key,status text,is_sensitive boolean,slug text,name text);
create table tag_category_assignments(id uuid primary key,category_id uuid,tag_id uuid);
insert into tag_categories
select md5('cat-'||i)::uuid,case when i>10 then md5('cat-'||(1+(i%9)))::uuid end,
 case when i<=10 then 0 else 1 end,'Category '||i,'cat-'||i,i,'Description',null
from generate_series(1,100)i;
insert into tag_categories values(md5('grandchild')::uuid,md5('cat-11')::uuid,2,'Grandchild','grandchild',101,null,null);
insert into unified_tags
select md5('tag-'||i)::uuid,case when i%7=0 then 'inactive' else 'active' end,i%5=0,case when i<=100 then 'mat-'||i else 'other-'||i end,'Tag '||i
from generate_series(1,4000)i;
insert into tag_category_assignments
select md5('assignment-'||i)::uuid,md5('cat-'||(1+i%99))::uuid,md5('tag-'||(1+i%4000))::uuid
from generate_series(1,12000)i;
insert into tag_category_assignments values(md5('grandchild-link')::uuid,md5('grandchild')::uuid,md5('tag-1')::uuid);
alter table unified_tags enable row level security;
create policy visible_tags on unified_tags for select using(not is_sensitive or (select auth.uid())is not null);
create table events(id uuid primary key,status text,duplicate_of_id uuid,series_next boolean,
 parent_event_id uuid,is_featured boolean,start_date timestamptz,end_date timestamptz,safety_gated boolean,payload text);
create index events_status_start on events(status,start_date);
insert into events
select md5('event-'||i)::uuid,case when i%5=0 then 'draft' else 'active' end,
 case when i%13=0 then md5('event-duplicate')::uuid end,i%7<>0,
 case when i%17=0 then md5('event-parent')::uuid end,
 case when i%23<>0 then i%19=0 end,'2026-12-04'::timestamptz+(i-10000)*interval '1 hour',
 case when i%3=0 then '2026-12-04'::timestamptz+(i-10000)*interval '1 hour'+interval '400 days' end,
 i%11=0,repeat(md5(i::text),32)
from generate_series(1,15000)i;
alter table events enable row level security;
create policy public_events on events for select using(not safety_gated or (select auth.uid())is not null);
grant usage on schema public,auth,api_private to anon,authenticated;
grant select on all tables in schema public to anon,authenticated;
analyze;
"""
event_where = """status='active' and duplicate_of_id is null and series_next=true and parent_event_id is null
and (end_date>='2026-12-04' or (end_date is null and start_date>='2026-12-04'))"""
event_queries = [f'select count(*) from events where {event_where}',
                 f'select id from events where {event_where} order by is_featured desc,start_date asc limit 1000']

def default_venue_query(definition):
    query = definition[definition.lower().index('  with base as ('):definition.lower().rindex(';\nend')]
    constants = dict(p_user_id='null::uuid', p_lat='null::numeric', p_lng='null::numeric',
                     p_sort="'relevance'", p_limit='24', p_offset='0', v_total='0::bigint',
                     v_q='null::text', v_category='null::text', v_city='null::text',
                     v_city_id='null::uuid', v_country_id='null::uuid', v_radius_km='null::numeric',
                     v_price='null::int', v_show_gated='false', v_cut_created='null::timestamptz',
                     v_only_featured='false', v_w_distance='0.55',
                     v_w_interest='0.0', v_w_behavior='0.0', v_w_quality='0.30', v_w_recency='0.10')
    for variable in ['v_prefs_categories','v_prefs_tags','v_prefs_groups','v_behavior_cats',
                     'v_tags','v_amenities','v_services','v_access','v_groups']:
        constants[variable] = "array[]::text[]"
    return re.sub(r'\b(?:'+ '|'.join(constants) +r')\b', lambda m: constants[m.group()], query)

with tempfile.TemporaryDirectory(prefix='qg-public-browse-') as directory:
    data = Path(directory) / 'db'
    subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale','--encoding=UTF8','--wal-segsize=1'],check=True,stdout=subprocess.DEVNULL)
    control = [str(PG/'pg_ctl'),'-D',str(data),'-l',directory+'/pg.log']
    subprocess.run(control+['-o',f'-k {directory} -p 55498 -c listen_addresses= -c shared_buffers=16MB -c max_wal_size=32MB -c min_wal_size=2MB -c fsync=off -c full_page_writes=off','-w','start'],check=True,stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'),'-h',directory,'-p','55498','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1']

    def sql(statement):
        result = subprocess.run(command,input=statement,text=True,capture_output=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    def plan(query, role='anon'):
        result = json.loads(sql((f'set role {role};' if role else '')+'explain(analyze,buffers,format json) '+query))[0]
        nodes = []
        def visit(node):
            nodes.append(node)
            for child in node.get('Plans',[]): visit(child)
        visit(result['Plan'])
        return {'ms':result['Execution Time'],'blocks':result['Plan'].get('Shared Hit Blocks',0)+result['Plan'].get('Shared Read Blocks',0),
                'tempBlocks':result['Plan'].get('Temp Written Blocks',0),
                'indexes':[n['Index Name'] for n in nodes if 'Index Name' in n],
                'sorts':sum(n['Node Type']=='Sort' for n in nodes),
                'indexOnly':any(n['Node Type']=='Index Only Scan' for n in nodes)}

    try:
        # This cluster is disposable: fixture durability must not consume the
        # disk needed by the query-plan/security regression checks themselves.
        sql(schema.replace('create table ', 'create unlogged table ')+tree+venue)
        sql('alter function public.get_category_tree(uuid) rename to category_tree_before;'+
            'alter function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer) rename to venues_ranked_before;')
        # Security properties and grants must survive CREATE OR REPLACE.
        sql(tree+venue)
        security = sql("select proname,prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid in ('public.get_category_tree(uuid)'::regprocedure,'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)'::regprocedure) order by proname")
        facet_tags = "select id,slug,name from unified_tags where status='active' and slug ~ '^(mat|occ|vibe|color|size|genre|fit)-' order by id"
        baseline_tags = sql(facet_tags)
        baseline_events = [sql('set role anon;'+q) for q in event_queries]
        event_before = [plan(q) for q in event_queries]
        patch = migration.read_text()
        sql('begin;'+patch+'commit;')
        assert security == sql("select proname,prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid in ('public.get_category_tree(uuid)'::regprocedure,'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)'::regprocedure) order by proname")
        checks = """
do $$declare sort text; filters jsonb; person uuid; geo numeric; page int; expected jsonb; actual jsonb;
begin
 foreach person in array array[null::uuid,md5('user')::uuid] loop
 perform set_config('request.jwt.claim.sub',coalesce(person::text,''),true);
 foreach sort in array array['relevance','name','city','category','created_at','featured','nearest','unknown',null] loop
 foreach filters in array array['{}','{"category":"bar","tags":["dance"],"amenities":["wifi"],"services":["food"],"accessibility":["step-free"],"groups":["queer"],"priceLevel":2}',
 '{"city":"Berlin"}','{"cityId":"'||md5('city-0')::uuid||'","city":"Berlin","countryId":"'||md5('country-0')::uuid||'"}',
 '{"radiusKm":1}','{"search":"Venue 12"}','{"category":"missing"}']::jsonb[] loop
 foreach geo in array array[null::numeric,52.01] loop
 foreach page in array array[0,7] loop
 select jsonb_agg(to_jsonb(x)) into expected from api_private.venues_ranked_before(person,geo,13,filters,sort,24,page) with ordinality x;
 select jsonb_agg(to_jsonb(x)) into actual from api_private.rpc_venues_ranked(person,geo,13,filters,sort,24,page) with ordinality x;
 if expected is distinct from actual then raise exception 'Venue results changed: %, %, %, %, %',person,sort,filters,geo,page;end if;
 end loop;end loop;end loop;end loop;end loop;
end$$;
"""
        sql(checks)
        sql("""do $$declare n int; expected jsonb; actual jsonb; begin
          foreach n in array array[0,1,24,null] loop
          select jsonb_agg(to_jsonb(x)) into expected from api_private.venues_ranked_before(p_limit=>n,p_offset=>1190) with ordinality x;
          select jsonb_agg(to_jsonb(x)) into actual from api_private.rpc_venues_ranked(p_limit=>n,p_offset=>1190) with ordinality x;
          if expected is distinct from actual then raise exception 'Limit/null/empty-page results changed';end if;
          end loop;end$$;""")
        for role in ['anon','authenticated']:
            jwt = "select set_config('request.jwt.claim.sub',md5('user')::uuid::text,false);" if role=='authenticated' else ''
            for parent in ['null',"md5('cat-1')::uuid","md5('cat-10')::uuid","md5('missing')::uuid"]:
                assert sql(f"set role {role};{jwt}select public.get_category_tree({parent})=public.category_tree_before({parent})").splitlines()[-1]=='t'
        assert baseline_events == [sql('set role anon;'+q) for q in event_queries]
        assert baseline_tags == sql(facet_tags)
        sql('vacuum analyze unified_tags; vacuum analyze events;')
        assert 'unified_tags_marketplace_facets_idx' in plan(facet_tags, None)['indexes']
        event_after = [plan(q) for q in event_queries]
        assert event_after[0]['indexOnly'], event_after
        assert event_after[1]['sorts']==0, event_after
        assert all('events_public_upcoming_browse_idx' in p['indexes'] for p in event_after),event_after
        sql('begin;'+patch+'commit;')
        # Production-sized wide catalog proves pagination before hydration and compact reads.
        sql("insert into venues select md5('large-'||g||v.id)::uuid,v.name,v.description,v.address,v.city,v.category,v.latitude,v.longitude,v.city_id,v.country_id,v.created_at,v.is_featured,v.verified,v.tags,v.target_groups,v.amenities,v.services,v.accessibility_attributes,v.price_range,v.data_source,v.duplicate_of_id,v.closed_at,v.safety_gated,v.payload from venues v cross join generate_series(1,99)g; vacuum analyze venues;")
        old_query = default_venue_query(venue)
        new_query = default_venue_query(patch)
        venue_before = plan(old_query)
        venue_after = plan(new_query)
        assert 'venues_public_rank_inputs_idx' in venue_after['indexes'], venue_after
        assert venue_after['indexOnly'], venue_after
        assert venue_after['blocks'] < venue_before['blocks']/4, (venue_before,venue_after)
        assert venue_after['tempBlocks']==0, venue_after
        # Repeated calls exercise PL/pgSQL's custom-to-generic plan decision.
        sql("select count(*) from generate_series(1,8)g cross join lateral api_private.rpc_venues_ranked(p_offset=>g-1)r;")
        # Exercise the unchanged filter-count RPC against sparse production-size tags.
        kink_source = (ROOT / 'supabase/migrations/99991795359027_kink_filter_terms.sql').read_text()
        kink_function = re.search(r'create or replace function public\.kink_filter_terms_list\(\)[\s\S]+?\$fn\$;', kink_source).group()
        kink_query = kink_function.split('as $fn$')[1].split('$fn$')[0].strip().rstrip(';')
        sql("""
          alter table unified_tags add column short_description text, add column merged_into_id uuid;
          create table kink_filter_terms(tag_id uuid,label text,term_group text,sort int,applies_to text[],public_without_18 boolean,enabled boolean);
          insert into kink_filter_terms select id,case when slug='mat-1' then 'Label' end,'group',row_number()over()::int,array['events','venues'],false,true from unified_tags where slug ~ '^mat-' limit 24;
          update kink_filter_terms set enabled=false where sort=24;
          update unified_tags set merged_into_id=md5('merged')::uuid where id=(select tag_id from kink_filter_terms where sort=23);
          alter table events add column tags text[];
          insert into events(id,status,start_date,end_date,safety_gated,tags,payload,duplicate_of_id)
          select md5('kink-event-'||i)::uuid,case when i%11=0 then 'draft' else 'active' end,
            now()+case when i%3=0 then interval '-1 year' else interval '1 day' end,
            case when i%7=0 then now()+interval '1 day' end,
            case when i%13=0 then null else i%5=0 end,
            case when i%79=0 then array['mat-1','mat-1','mat-2'] when i%83=0 then array['mat-3','mat-7'] else array['unrelated'] end,
            repeat('x',400),case when i%17=0 then md5('duplicate')::uuid end
          from generate_series(1,80000)i;
          with numbered as (select id,row_number()over() i from venues)
          update venues v set tags=case when n.i%79=0 then array['mat-1','mat-1','mat-2'] when n.i%83=0 then array['mat-3','mat-7'] else array['unrelated'] end from numbered n where n.id=v.id;
          grant select on kink_filter_terms to anon,authenticated;
          analyze venues;analyze events;
        """+kink_function+'grant execute on function kink_filter_terms_list() to anon,authenticated;')
        kink_security = sql("select pg_get_functiondef(oid),proacl,proowner from pg_proc where oid='public.kink_filter_terms_list()'::regprocedure")
        def kink_results(role, signed_in):
            jwt = "select set_config('request.jwt.claim.sub','"+("11111111-1111-1111-1111-111111111111" if signed_in else "")+"',false);"
            return sql('set role '+role+';'+jwt+'select jsonb_agg(to_jsonb(t)) from kink_filter_terms_list() t;').splitlines()[-1]
        contexts = [(role, signed_in) for role in ['anon','authenticated'] for signed_in in [False,True]]
        sql("""
          create table marketplace_listings(id int,status text,overview_eligible boolean,department text,content_rating text,payload text);
          insert into marketplace_listings select i,case when i%13=0 then null when i%17=0 then 'draft' else 'active' end,i%11<>0,
            case when i%3=0 then 'books' else 'apparel' end,case when i%7=0 then 'explicit' else 'sfw' end,repeat('x',256) from generate_series(1,80000)i;
          alter table marketplace_listings enable row level security;
          create policy visible_listings on marketplace_listings for select using(coalesce(status,'active')='active');
          grant select on marketplace_listings to anon,authenticated;
          create table organizations(country_id uuid,safety_gated boolean,status text,payload text);
          insert into organizations select md5('country-'||(i%2))::uuid,i%7=0,case when i%11=0 then 'draft' else 'active' end,repeat('x',256) from generate_series(1,10000)i;
          grant select on organizations to anon,authenticated;
          vacuum analyze marketplace_listings;vacuum analyze events;vacuum analyze venues;vacuum analyze organizations;
        """)
        count_queries = ["select count(*) from marketplace_listings where status='active' and overview_eligible and department='apparel' and content_rating in('sfw','suggestive')",
                         "select count(*) from events where duplicate_of_id is null",
                         "select count(*) from venues where country_id=md5('country-0')::uuid and safety_gated and duplicate_of_id is null and closed_at is null",
                         "select count(*) from organizations where country_id=md5('country-0')::uuid and safety_gated and status='active'"]
        def count_results(role, signed_in):
            jwt = "select set_config('request.jwt.claim.sub','"+("11111111-1111-1111-1111-111111111111" if signed_in else "")+"',false);"
            return [sql('set role '+role+';'+jwt+query).splitlines()[-1] for query in count_queries]
        count_before = [count_results(*context) for context in contexts]
        count_plan_before = [plan(query) for query in count_queries]
        kink_before = [kink_results(*context) for context in contexts]
        assert kink_before[0] != kink_before[1], 'Safety gating needs a positive control'
        kink_plan_before = plan(kink_query, None)
        kink_patch, = (ROOT / 'supabase/migrations').glob('*_public_filter_tag_indexes.sql')
        sql(kink_patch.read_text())
        assert kink_before == [kink_results(*context) for context in contexts]
        assert count_before == [count_results(*context) for context in contexts]
        assert kink_security == sql("select pg_get_functiondef(oid),proacl,proowner from pg_proc where oid='public.kink_filter_terms_list()'::regprocedure")
        kink_plan_after = plan(kink_query, None)
        count_plan_after = [plan(query) for query in count_queries]
        for before, after, index in zip(count_plan_before, count_plan_after, ['marketplace_listings_public_category_count_idx','events_public_dataset_count_idx','venues_gated_country_count_idx','organizations_gated_country_count_idx']):
            assert after['indexOnly'] and index in after['indexes'], after
            assert after['blocks'] < before['blocks']/2, (before,after)
        assert {'venues_public_kink_tags_idx','events_public_kink_tags_idx'} <= set(kink_plan_after['indexes']), kink_plan_after
        assert kink_plan_after['blocks'] < kink_plan_before['blocks']/2, (kink_plan_before,kink_plan_after)
        sql(kink_patch.read_text())
        assert kink_before == [kink_results(*context) for context in contexts]
        print(json.dumps({'kinkRoleParity':len(contexts),'kinkBefore':kink_plan_before,'kinkAfter':kink_plan_after,'countsBefore':count_plan_before,'countsAfter':count_plan_after}))
        sql("""
          alter table marketplace_listings add column lgbti_relevance_score numeric,add column quality_score numeric;
          update marketplace_listings set lgbti_relevance_score=case when id%9<>0 then id end,quality_score=case when id%13<>0 then id end;
          insert into venues(id,city_id,category,safety_gated)
          select md5('threshold-'||i)::uuid,md5('threshold-city')::uuid,'bar',i>8 from generate_series(1,10)i;
          alter table venues enable row level security;
          create policy visible_venues on venues for select using(not safety_gated or (select auth.uid())is not null);
          vacuum analyze marketplace_listings;vacuum analyze venues;
        """)
        recommendation_queries = [f"select * from marketplace_listings where status='active' and overview_eligible and content_rating in('sfw','suggestive') and department='{department}' and id<>{excluded} order by lgbti_relevance_score desc nulls last,quality_score desc nulls last limit 4" for department in ['apparel','books'] for excluded in [0,80000]]
        recommendation_before = [sql('set role anon;'+query) for query in recommendation_queries]
        recommendation_plan_before = plan(recommendation_queries[0])
        pool_query = """select city_id,count(*)::int venue_count,
          count(*)filter(where category in('bar','club'))::int nightlife_count,
          count(*)filter(where category='sauna')::int sauna_count,
          count(*)filter(where category in('cafe','restaurant'))::int cafe_count,
          count(*)filter(where category='community_center')::int community_count,
          count(*)filter(where category='outdoor')::int outdoor_count,
          count(*)filter(where category='shop')::int shop_count
          from venues where city_id is not null and duplicate_of_id is null and closed_at is null
          group by city_id having count(*)>=10 order by city_id"""
        def pool_results(role,signed_in):
            jwt = "set request.jwt.claim.sub='"+("11111111-1111-1111-1111-111111111111" if signed_in else "")+"';"
            return sql('set role '+role+';'+jwt+pool_query).splitlines()
        pool_before = [pool_results(*context) for context in contexts]
        assert pool_before[0]!=pool_before[1], 'Signed-in visibility must change the station threshold'
        pool_plan_before = plan(pool_query)
        final_patch, = (ROOT / 'supabase/migrations').glob('*_public_detail_query_timeouts.sql')
        related_source = (ROOT / 'supabase/migrations/20260619190000_related_by_tags.sql').read_text()
        related_original = re.search(r'create or replace function public\.related_by_tags\([\s\S]+?\$\$;',related_source).group().replace('public.related_by_tags(', 'api_private.related_by_tags(',1)
        sql("""
          create schema extensions;
          create table search_documents(entity_type text,entity_id uuid,title text,slug text,city text,country text,image_url text,facets jsonb,is_featured boolean,quality_score numeric,closed_at timestamptz,liveness_status text,start_date timestamptz,end_date timestamptz,payload text);
          create unique index search_documents_entity_unique on search_documents(entity_type,entity_id);
          create index search_documents_tags_gin on search_documents using gin((facets->'tags'));
          insert into search_documents
          select case when i%3=0 then 'event' else 'venue' end,md5('related-'||i)::uuid,'Title '||i,'slug-'||i,'City','Country','https://img.queer.guide/'||i||'.webp',
            jsonb_build_object('tags',case when i%7=0 then '[]'::jsonb when i%11=0 then 'null'::jsonb else to_jsonb(array['shared',case when i%5=0 then 'shared' else 'other' end,'tag-'||(i%9)]) end),
            case when i%13<>0 then i%3=0 end,case when i%17<>0 then i end,
            case when i%19=0 then now() end,case when i%23=0 then 'dead' end,
            case when i%3=0 then now()+case when i%5=0 then interval '-2 days' else interval '2 days' end end,
            case when i%29=0 then now()+interval '1 day' end,repeat(md5(i::text),32)
          from generate_series(1,10000)i;
          grant select on search_documents to anon,authenticated;
          analyze search_documents;
        """+related_original+"alter function api_private.related_by_tags(text,uuid,integer) rename to related_by_tags_before;"+related_original)
        related_security = sql("select prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid='api_private.related_by_tags(text,uuid,integer)'::regprocedure")
        sql(final_patch.read_text())
        assert related_security == sql("select prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid='api_private.related_by_tags(text,uuid,integer)'::regprocedure")
        related_checks = """do $$declare entity text; seed int; lim int; expected jsonb; actual jsonb; begin
          foreach seed in array array[1,3,5,7,11,99999] loop
          entity:=case when seed%3=0 then 'event' else 'venue' end;
          foreach lim in array array[1,8,12,24,0,-3,null,100] loop
          expected:=api_private.related_by_tags_before(entity,md5('related-'||seed)::uuid,lim);
          actual:=api_private.related_by_tags(entity,md5('related-'||seed)::uuid,lim);
          if expected is distinct from actual then raise exception 'Related JSON changed: %, %',seed,lim;end if;
          end loop;end loop;end$$;"""
        for role in ['anon','authenticated']:
            sql('set role '+role+';'+related_checks)
        related_body = final_patch.read_text().split('as $function$')[1].split('$function$')[0].strip().rstrip(';')
        related_query = related_body.replace('p_entity_type', "'venue'").replace('p_entity_id', "md5('related-1')::uuid").replace('p_limit','8')
        related_plan = plan(related_query,None)
        assert 'search_documents_tags_gin' in related_plan['indexes'] and 'search_documents_entity_unique' in related_plan['indexes'],related_plan
        assert related_plan['indexes'].count('search_documents_entity_unique') == 2, 'Selected related rows must hydrate through bounded entity lookups'
        print(json.dumps({'relatedParityCases':2*6*8,'relatedPlan':related_plan}))
        assert recommendation_before == [sql('set role anon;'+query) for query in recommendation_queries]
        recommendation_plans = [plan(query) for query in recommendation_queries]
        assert all('marketplace_listings_public_recommendation_idx' in p['indexes'] and p['sorts']==0 for p in recommendation_plans),recommendation_plans
        assert recommendation_plans[0]['blocks']<recommendation_plan_before['blocks']/10,(recommendation_plan_before,recommendation_plans)
        assert pool_before == [pool_results(*context) for context in contexts]
        pool_plan_after = plan(pool_query)
        assert pool_plan_after['indexOnly'] and 'venues_line_station_pool_idx' in pool_plan_after['indexes'],pool_plan_after
        assert pool_plan_after['blocks']<pool_plan_before['blocks']/4,(pool_plan_before,pool_plan_after)
        sql(final_patch.read_text())
        assert pool_before == [pool_results(*context) for context in contexts]
        print(json.dumps({'recommendationBefore':recommendation_plan_before,'recommendationAfter':recommendation_plans,'poolBefore':pool_plan_before,'poolAfter':pool_plan_after}))
        sql("""alter table marketplace_listings add column created_at timestamptz;
          update marketplace_listings set created_at=case when id%19<>0 then '2026-12-04'::timestamptz-id*interval '1 second' end;
          vacuum analyze marketplace_listings;""")
        arrivals_queries = [f"select * from marketplace_listings where status='active' and overview_eligible and content_rating in('sfw','suggestive') and created_at>='{cutoff}' order by created_at desc limit 12" for cutoff in ['2026-11-20','2027-01-01']]
        arrivals_before = [sql('set role '+role+';'+query) for role in ['anon','authenticated'] for query in arrivals_queries]
        arrivals_plan_before = plan(arrivals_queries[0])
        arrivals_patch, = (ROOT / 'supabase/migrations').glob('*_shop_new_arrival_loading_index.sql')
        sql(arrivals_patch.read_text())
        assert arrivals_before == [sql('set role '+role+';'+query) for role in ['anon','authenticated'] for query in arrivals_queries]
        arrivals_plans = [plan(query) for query in arrivals_queries]
        assert all('marketplace_listings_public_new_arrivals_idx' in p['indexes'] and p['sorts']==0 for p in arrivals_plans),arrivals_plans
        assert arrivals_plans[0]['blocks']<arrivals_plan_before['blocks']/10,(arrivals_plan_before,arrivals_plans)
        sql(arrivals_patch.read_text())
        assert arrivals_before == [sql('set role '+role+';'+query) for role in ['anon','authenticated'] for query in arrivals_queries]
        print(json.dumps({'arrivalsRoleParity':4,'arrivalsBefore':arrivals_plan_before,'arrivalsAfter':arrivals_plans}))
        # Full station-pool parity, including role gates and unbounded event text.
        sql("""
          create table countries(id uuid primary key,name text,code text,currency text,equality_score int,lgbti_criminalization jsonb);
          create table cities(id uuid primary key,name text,slug text,image_url text,description text,safety_notes text,
            editorial_hook text,latitude numeric,longitude numeric,timezone text,population bigint,lgbt_friendly_rating int,country_id uuid,duplicate_of_id uuid);
          create table queer_villages(id uuid primary key,city_id uuid,name text,featured boolean,duplicate_of_id uuid);
          insert into countries values(md5('country-0')::uuid,'Country','XX','EUR',50,'{}');
          insert into cities select md5('city-'||i)::uuid,'City '||i,'city-'||i,'https://img.queer.guide/city.webp','Prose','Safety',null,1,2,null,null,null,md5('country-0')::uuid,null from generate_series(0,1)i;
          insert into cities select md5('threshold-city')::uuid,'Threshold','threshold','photo','Prose','Safety',null,1,2,null,null,null,md5('country-0')::uuid,null;
          insert into queer_villages values(md5('village')::uuid,md5('city-0')::uuid,'Village',true,null);
          alter table events add column city_id uuid,add column title text,add column event_type text;
          update events set city_id=case when id::text<'f' then md5('city-'||(ascii(id::text)%2))::uuid end,
            title='Title '||id,event_type=case when id::text<'2' then 'PRIDE festival' when id::text<'3' then null else repeat(md5(id::text),300) end;
          grant select on countries,cities,queer_villages to anon,authenticated;
          vacuum analyze events;
        """)
        station_source = (ROOT/'supabase/migrations/20260901100000_line_station_pool.sql').read_text()
        station_original = re.search(r'create or replace function public.line_station_pool\(\)[\s\S]+?\$\$;',station_source).group()
        sql(station_original)
        sql('alter function public.line_station_pool() rename to station_pool_before;'+station_original)
        station_security = sql("select prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid='public.line_station_pool()'::regprocedure")
        station_patch, = (ROOT/'supabase/migrations').glob('*_travel_station_event_aggregates.sql')
        def station_results(role,signed_in):
            uid = "md5('user')::uuid::text" if signed_in else "''"
            return sql(f"set role {role};select set_config('request.jwt.claim.sub',{uid},false);select coalesce(jsonb_agg(to_jsonb(x) order by id),'[]') from public.line_station_pool() x").splitlines()[-1]
        station_before = [station_results(*context) for context in contexts]
        assert station_before[0] != station_before[1], 'Station RLS parity needs a positive gated-city control'
        old_event_query = "select city_id,count(*)::int,count(*) filter(where event_type ilike '%pride%')::int,min(start_date),(array_agg(title order by start_date))[1],array_agg(distinct to_char(start_date at time zone 'UTC','YYYY-MM')) from events where city_id is not null and duplicate_of_id is null and start_date>=now() group by city_id"
        station_event_before = plan(old_event_query)
        sql(station_patch.read_text())
        assert station_before == [station_results(*context) for context in contexts]
        assert station_security == sql("select prosecdef,proconfig,proacl,provolatile,proowner from pg_proc where oid='public.line_station_pool()'::regprocedure")
        station_narrow = plan("select city_id,count(*),min(start_date),array_agg(distinct to_char(start_date at time zone 'UTC','YYYY-MM')) from events where city_id is not null and duplicate_of_id is null and start_date>=now() group by city_id")
        assert station_narrow['indexOnly'] and 'events_line_station_dates_idx' in station_narrow['indexes'],station_narrow
        assert station_narrow['blocks'] < station_event_before['blocks']/4,(station_event_before,station_narrow)
        pride_plan = plan("select city_id,count(*) from events where city_id is not null and duplicate_of_id is null and start_date>=now() and event_type ilike '%pride%' group by city_id")
        assert pride_plan['indexOnly'] and 'events_line_station_pride_idx' in pride_plan['indexes'],pride_plan
        # Equal-date titles were unspecified previously. Preserve every other
        # field exactly; selected title must belong to the earliest visible date.
        sql("insert into events(id,city_id,title,event_type,start_date,safety_gated) values(md5('tie-a')::uuid,md5('city-0')::uuid,null,'pride',now()+interval '1 minute',false),(md5('tie-b')::uuid,md5('city-0')::uuid,'Tied','pride',now()+interval '1 minute',false)")
        for role,signed_in in contexts:
            uid = "md5('user')::uuid::text" if signed_in else "''"
            check = """do $$declare expected jsonb;actual jsonb;begin
              select jsonb_agg(to_jsonb(x)-'next_event_title' order by id) into expected from station_pool_before() x;
              select jsonb_agg(to_jsonb(x)-'next_event_title' order by id) into actual from line_station_pool() x;
              if expected is distinct from actual then raise exception 'Tied-date station aggregates changed';end if;
              if exists(select 1 from line_station_pool() s where s.next_event_at is not null and not exists(
                select 1 from events e where e.city_id=s.id and e.duplicate_of_id is null and e.start_date=s.next_event_at and e.title is not distinct from s.next_event_title)) then raise exception 'Next title not from earliest visible event';end if;
            end$$;"""
            sql(f"set role {role};select set_config('request.jwt.claim.sub',{uid},false);"+check)
        sql(station_patch.read_text())
        print(json.dumps({'stationRoleParity':len(contexts),'stationTiedDateCases':len(contexts),'stationEventBefore':station_event_before,'stationNarrowAfter':station_narrow,'stationPrideAfter':pride_plan}))
        # Admin field summary is service-only and emits aggregates, never sessions.
        sql("""
          create role service_role nologin;
          create schema umami;
          create table umami.website(website_id uuid primary key,name text);
          create table umami.website_event(event_id uuid primary key,website_id uuid,created_at timestamptz,event_name text);
          create table umami.event_data(event_id uuid,event_key text,event_string_value text,event_numeric_value numeric,primary key(event_id,event_key));
          insert into umami.website values(md5('website')::uuid,'Queer Guide'),(md5('other-website')::uuid,'Other');
        """)
        summary_patch, = (ROOT/'supabase/migrations').glob('*_web_performance_summary.sql')
        sql(summary_patch.read_text())
        build_patch, = (ROOT/'supabase/migrations').glob('*_speed_build_filter.sql')
        sql(build_patch.read_text())
        empty = json.loads(sql('set role service_role;select public.web_performance_summary()'))
        assert empty['rows']==[] and empty['sampledEvents']==0,empty
        assert sql("select not has_function_privilege('anon','public.web_performance_summary(integer)','execute') and not has_function_privilege('authenticated','public.web_performance_summary(integer)','execute') and has_function_privilege('service_role','public.web_performance_summary(integer)','execute')")=='t'
        sql("""
          insert into umami.website_event select md5('sample-'||i)::uuid,md5('website')::uuid,now(),'web_vital' from generate_series(1,5)i;
          insert into umami.event_data select md5('sample-'||i)::uuid,'metric','LCP',null from generate_series(1,5)i;
          insert into umami.event_data select md5('sample-'||i)::uuid,'value',case when i=5 then 'NaN' else (i*1000)::text end,null from generate_series(1,5)i;
          insert into umami.event_data select md5('sample-'||i)::uuid,'device','mobile',null from generate_series(1,5)i;
          insert into umami.event_data select md5('sample-'||i)::uuid,'route','/marketplace/:slug',null from generate_series(1,5)i;
          insert into umami.event_data select md5('sample-'||i)::uuid,'build','abcdef123456',null from generate_series(1,5)i;
          insert into umami.website_event values(md5('failure')::uuid,md5('website')::uuid,now(),'image_failure');
          insert into umami.event_data values(md5('failure')::uuid,'value','1234',null);
          insert into umami.website_event values(md5('old')::uuid,md5('website')::uuid,now()-interval '40 days','web_vital'),(md5('foreign')::uuid,md5('other-website')::uuid,now(),'image_failure');
        """)
        summary = json.loads(sql('set role service_role;select public.web_performance_summary()'))
        metric = next(row for row in summary['rows'] if row['metric']=='LCP')
        assert metric['samples']==4 and metric['p75']==3250 and metric['device']=='mobile' and metric['build']=='abcdef123456',summary
        failure = next(row for row in summary['rows'] if row['metric']=='Image failures')
        assert failure['samples']==1 and failure['p75'] is None,summary
        assert summary['sampledEvents']==6 and not summary['atLimit'],summary
        assert json.loads(sql('set role service_role;select public.web_performance_summary(999)'))['days']==30
        assert json.loads(sql('set role service_role;select public.web_performance_summary(-1)'))['days']==1
        sql(build_patch.read_text())
        assert sql("select not has_function_privilege('anon','public.web_performance_summary(integer,text)','execute') and not has_function_privilege('authenticated','public.web_performance_summary(integer,text)','execute')")=='t'
        filtered = json.loads(sql("set role service_role;select public.web_performance_summary(7,'abcdef123456')"))
        assert filtered['sampledEvents']==5 and filtered['rows']==[metric],filtered
        assert json.loads(sql("set role service_role;select public.web_performance_summary(7,'abcdef1')"))['rows']==[]
        print(json.dumps({'performanceSummaryServiceOnly':True,'performanceSummaryMalformedValuesIgnored':True,'performanceSummaryP75':metric['p75']}))
        # Exercise the deployed eight-argument reader and both top-N shortcuts.
        # Earlier parity assertions remain against the historical seven-argument body.
        sql("""
          create schema if not exists extensions;
          create extension if not exists pg_trgm with schema extensions;
          alter table venues add column review_status text default 'approved';
          delete from venues where id not in(select id from venues order by id limit 400);
          create function public.rpc_venues_ranked(p_user_id uuid default null,p_lat numeric default null,p_lng numeric default null,
           p_filters jsonb default '{}',p_sort text default 'relevance',p_limit integer default 24,p_offset integer default 0)
           returns table(venue jsonb,score numeric,distance_m numeric,total_count bigint)language sql stable set search_path='' as
           $$select * from api_private.rpc_venues_ranked($1,$2,$3,$4,$5,$6,$7)$$;
        """)
        optional, = (ROOT/'supabase/migrations').glob('*_venues_ranked_optional_total.sql')
        shortcut, = (ROOT/'supabase/migrations').glob('*_venues_ranked_topn_shortcut.sql')
        sql('begin;'+optional.read_text()+shortcut.read_text()+'commit;')
        signature = 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'
        security_query = ("select prosecdef,proowner,proacl,provolatile,array_remove(proconfig,'plan_cache_mode=force_custom_plan') "
                          "from pg_proc where oid='"+signature+"'::regprocedure")
        live_security = sql(security_query)
        public_wrapper = sql("select pg_get_functiondef('public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure)")
        cases = []
        expected = []
        for person in [None, 'user']:
            for sort in ['relevance','created_at','featured','name','nearest']:
                for filters in [{}, {'search':'Venue 12'}, {'category':'bar','tags':['unrelated']}, {'city':'Berlin'}]:
                    for offset in [0,7]:
                        for total in [True,False]:
                            uid = "md5('user')::uuid" if person else 'null::uuid'
                            claim = "md5('user')::uuid::text" if person else "''"
                            role = 'authenticated' if person else 'anon'
                            query = (f"set role {role};select set_config('request.jwt.claim.sub',{claim},false);"
                                     f"select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.rpc_venues_ranked({uid},52.01,13,"
                                     f"'{json.dumps(filters)}'::jsonb,'{sort}',24,{offset},{str(total).lower()})x;")
                            cases.append(query)
                            expected.append(sql(query).splitlines()[-1])
        # Enough newest/featured archived rows to break an unfiltered cutoff.
        sql("""insert into venues(id,name,description,address,created_at,is_featured,verified,safety_gated,review_status)
          select md5('archived-'||i)::uuid,'Archived sentinel '||i,'Archived support office','Old address',
           now()+interval '1 year',true,true,false,'archived' from generate_series(1,80)i;""")
        assert sql("select count(*)>0 from public.rpc_venues_ranked(p_filters=>'{\"search\":\"Archived sentinel\"}')")=='t', 'Missing positive archive-leak control'
        live_patch, = (ROOT/'supabase/migrations').glob('*_venues_ranked_live_identity.sql')
        sql('begin;'+live_patch.read_text()+'commit;')
        assert live_security == sql(security_query), 'Ranking identity/security attributes changed'
        assert public_wrapper == sql("select pg_get_functiondef('public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure)"), 'Public wrapper changed'
        assert expected == [sql(query).splitlines()[-1] for query in cases], 'Archive exclusion changed live ranking, totals, privacy or pagination'
        assert sql("select count(*)=0 from public.rpc_venues_ranked(p_filters=>'{\"search\":\"Archived sentinel\"}')")=='t'
        sql('begin;'+live_patch.read_text()+'commit;')
        assert expected[0] == sql(cases[0]).splitlines()[-1], 'Reader patch replay changed results'
        # Production-sized catalog: selective search must use the multicolumn
        # trigram index, and anonymous default ranking must stay index-only.
        sql("""insert into venues(id,name,description,address,created_at,is_featured,verified,safety_gated,review_status)
          select md5('rank-scale-'||i)::uuid,'Unrelated venue '||i,repeat('Ordinary description ',20),'Other street',
           now()-interval '30 days',false,false,false,'approved' from generate_series(1,120000)i;
          insert into venues(id,name,description,address,created_at,safety_gated,review_status)
          values(md5('rank-needle-name')::uuid,'rankedneedle','Public desk','Street',now(),false,'approved'),
           (md5('rank-needle-description')::uuid,'Other','rankedneedle','Street',now(),false,'approved'),
           (md5('rank-needle-address')::uuid,'Other','Public desk','rankedneedle',now(),false,'approved');
          vacuum analyze venues;""")
        live_definition = sql("select pg_get_functiondef('"+signature+"'::regprocedure)")
        # SECURITY DEFINER runs the body as owner; anon RLS would prevent
        # non-leakproof ILIKE predicates from reaching the search index.
        live_default_plan = plan(default_venue_query(live_definition), role=None)
        assert live_default_plan['indexOnly'] and 'venues_public_live_rank_inputs_idx' in live_default_plan['indexes'],live_default_plan
        eligibility = "duplicate_of_id is null and closed_at is null and review_status is distinct from 'archived' and data_source is distinct from 'refuge-restrooms' and safety_gated is not true"
        search_plan = plan("select id from venues where "+eligibility+" and (name ilike '%rankedneedle%' or coalesce(description,'')ilike '%rankedneedle%' or coalesce(address,'')ilike '%rankedneedle%')", role=None)
        assert 'venues_public_live_search_idx' in search_plan['indexes'],search_plan
        assert sql("select count(*)=3 from public.rpc_venues_ranked(p_filters=>'{\"search\":\"rankedneedle\"}')")=='t'
        assert sql("select 'plan_cache_mode=force_custom_plan'=any(proconfig)from pg_proc where oid='"+signature+"'::regprocedure")=='t'
        print(json.dumps({'liveVenueArchiveParityCases':len(cases),'liveVenueSearchPlan':search_plan,'liveVenueDefaultPlan':live_default_plan}))
        print(json.dumps({'venueParityCases':2*9*7*2*2,'treeRoleCases':8,'eventsBefore':event_before,'eventsAfter':event_after,'venueBefore':venue_before,'venueAfter':venue_after}))
    finally:
        subprocess.run(control+['-m','immediate','-w','stop'],check=False,stdout=subprocess.DEVNULL)
