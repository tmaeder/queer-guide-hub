create table hybrid_cases as
select query,filters,vector,10 n,0 offset_,
  api_private.search_hybrid(query,vector,null,filters,p_limit=>10,p_offset=>0) result
from unnest(array['gay bar','bar','ber','berlin','berlinn','zznomatch','Community member',''])query
cross join unnest(array['{}','{"city":"Berlin"}','{"include_gated":true}','{"country":"DE"}','{"is_free":false}']::jsonb[])filters
cross join unnest(array[null::extensions.vector,array[0.004]::extensions.vector])vector;
insert into hybrid_cases
select query,filters,vector,3,2,
 api_private.search_hybrid(query,vector,null,filters,p_limit=>3,p_offset=>2)
from hybrid_cases where query='gay bar';
create table hybrid_metadata as select proconfig,prosecdef,proacl,proowner,provolatile
from pg_proc where oid='api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;

alter table hybrid_cases add column lat double precision,add column lng double precision,add column radius double precision;
insert into hybrid_cases
select 'gay bar','{}'::jsonb,vector,10,0,
 api_private.search_hybrid('gay bar',vector,null,'{}',p_lat=>52,p_lng=>13,p_radius_km=>50,p_limit=>10),52,13,50
from unnest(array[null::extensions.vector,array[0.004]::extensions.vector])vector;
