-- Preserve catalogue proof exactly while avoiding a SQL function invocation per venue/name comparison.
set local lock_timeout='5s';
create or replace function api_private.review_venue_catalogue_context(p_city uuid,p_country uuid,p_name text)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare normalized_name text:=public.dedup_despace(p_name); result jsonb;
begin
 with candidates as materialized (
  select v.id,v.name,v.address,v.website,v.latitude,v.longitude,
   pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(v.name,''))),'[^a-z0-9]','','g')=normalized_name exact_name,
   extensions.similarity(v.name,p_name) similarity
  from public.venues v where v.city_id=p_city and v.country_id=p_country
   and v.duplicate_of_id is null and v.closed_at is null
 ), chosen as (
  select id,name,address,website,latitude,longitude from candidates
  where exact_name or similarity>=0.80
  order by exact_name desc,similarity desc,id limit 6
 )
 select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]') into result from chosen v;
 return result;
end $fn$;

