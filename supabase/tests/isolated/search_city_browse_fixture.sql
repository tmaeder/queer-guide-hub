create schema extensions;
create schema api_private;
create extension unaccent with schema extensions;
create domain extensions.vector as double precision[];
set search_path=public,extensions;
create table search_documents(doc_id int primary key,city text,title text,search_tsv tsvector);
insert into search_documents
select i, case when i<6 then 'Zurich' when i<11 then null else 'Other '||i end,
 case when i<11 then 'Zurich community '||i else 'Unrelated '||i end,
 to_tsvector('simple',case when i<11 then 'Zurich community '||i else 'Unrelated '||i end)
from generate_series(1,50000)i;
create index search_fixture_tsv on search_documents using gin(search_tsv);
CREATE OR REPLACE FUNCTION api_private.search_hybrid(p_query text DEFAULT ''::text, p_query_vec vector DEFAULT NULL::vector, p_content_types text[] DEFAULT NULL::text[], p_filters jsonb DEFAULT '{}'::jsonb, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_km double precision DEFAULT NULL::double precision, p_now timestamp with time zone DEFAULT now(), p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_price_min numeric DEFAULT NULL::numeric, p_price_max numeric DEFAULT NULL::numeric, p_sort text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare result jsonb;
begin
execute $q$with p2 as materialized (
  select nullif($1,'') as q0, $4->>'detected_city' as dcity,
    lower(coalesce($4->>'city', $4->>'detected_city')) as boost_city,
    case when ($4->>'keyword')::boolean then $1 else null end as eff_q
), base as (select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and ((p.boost_city is null) or (p.boost_city is not null and lower(sd.city)=p.boost_city) or (p.dcity is not null and sd.city is null and sd.search_tsv @@ websearch_to_tsquery('simple',unaccent(p.q0)))))
select coalesce(jsonb_agg(doc_id order by doc_id),'[]'::jsonb) from base$q$
into result
using p_query, p_query_vec, p_content_types, p_filters, p_lat, p_lng, p_radius_km, p_now, p_limit, p_offset, p_date_from, p_date_to, p_price_min, p_price_max, p_sort;
return result;
end
$function$;

create table test_cases(query text,filters jsonb);
insert into test_cases values
('', '{}'), ('Zurich','{}'), ('Zurich','{"detected_city":"Zurich"}'),
('Zurich','{"city":"ZURICH"}'), ('Zurich','{"city":"Zurich","detected_city":"Zurich"}'),
('Zurich','{"city":"Other 20","detected_city":"Zurich"}'),
('Zurich','{"city":"Missing","detected_city":"Zurich"}'),
('Zurich','{"city":"Other 20"}'),
('Zurich','{"detected_city":"Zurich","keyword":true}'),
('No match','{"detected_city":"Zurich"}'), ('','{"city":""}');
create table baseline as select *,api_private.search_hybrid(p_query=>query,p_filters=>filters) result from test_cases;
create table original_metadata as select proconfig,prosecdef from pg_proc
 where oid='api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;
