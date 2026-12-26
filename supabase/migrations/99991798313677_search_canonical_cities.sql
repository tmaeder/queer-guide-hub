-- The city field in the CMS searched only cities bound to a GeoNames id: 7,479 of 18,492. Geneva,
-- Alabama, New York and Illinois are in the catalogue but not bound, so the field offered "Create".
--
-- This search covers every canonical city, bound or not. It matches the name, the stored aliases and,
-- where bound, the GeoNames names, and it reads a region or country typed after the name ("Geneva, AL",
-- "Geneva Illinois"). `exact` tells the field that the typed city exists, so it must not offer to create
-- it. search_bound_geonames_cities stays for clients that are still open on the old build.
create or replace function public.search_canonical_cities(p_query text,p_country_id uuid default null)
returns table(id uuid,name text,country_id uuid,country_name text,country_code text,region_code text,region_name text,exact boolean)
language sql stable set search_path='' as $$
  with input as (
    select btrim(p_query) q,public.normalize_name(p_query) k
    where char_length(btrim(p_query)) between 2 and 100
  ), words as (
    select k,string_to_array(k,' ') w from input where k<>''
  ), splits as (
    -- "geneva new york" -> geneva + new york; the second part must then name the region or country.
    select array_to_string(w[1:i],' ') k,array_to_string(w[i+1:],' ') place
    from words,generate_series(1,cardinality(w)-1) i
  ), hits as (
    select c.id,c.name_normalized=i.k as exact,''::text place from input i
    join public.cities c on c.name_normalized like i.k||'%' where i.k<>''
    union all
    select a.city_id,true,'' from input i join public.city_aliases a on a.alias_key=i.k where i.k<>''
    union all
    -- Names in other scripts have no normalized form.
    select a.city_id,true,'' from input i join public.city_aliases a on lower(a.alias)=lower(i.q)
    union all
    select c.id,true,'' from input i join public.geonames_places g
      on api_private.geonames_alias_keys(array[g.name,g.ascii_name,g.name_en]||g.alternate_names) @> array[lower(i.q)]
    join public.cities c on c.geonames_id=g.id
    union all
    select c.id,true,s.place from splits s join public.cities c on c.name_normalized=s.k
    union all
    select a.city_id,true,s.place from splits s join public.city_aliases a on a.alias_key=s.k
  ), found as (
    select c.id,coalesce(nullif(c.name_en,''),c.name) as name,c.country_id,k.name as country_name,k.code as country_code,
      c.region_code,coalesce(d.name,nullif(btrim(c.region_name),'')) as region_name,bool_or(h.exact) as exact,
      c.population,c.shell_status::text='ghost' as empty_page
    from hits h join public.cities c on c.id=h.id join public.countries k on k.id=c.country_id
    left join public.geo_subdivisions d on d.code=c.region_code
    where c.duplicate_of_id is null and (p_country_id is null or c.country_id=p_country_id)
      and coalesce(c.enrichment_status#>>'{disposition,state}','')<>'not_a_city'
      and (h.place='' or h.place in (lower(k.code),lower(split_part(c.region_code,'-',2)),public.normalize_name(c.region_code))
        or public.normalize_name(coalesce(d.name,c.region_name)) like h.place||'%'
        or public.normalize_name(k.name) like h.place||'%')
    group by c.id,k.name,k.code,d.name
  )
  select f.id,f.name,f.country_id,f.country_name,f.country_code,f.region_code,f.region_name,f.exact from found f
  order by f.exact desc,coalesce(f.empty_page,false),f.population desc nulls last,f.name,f.id
  limit 20;
$$;
revoke all on function public.search_canonical_cities(text,uuid) from public,anon;
grant execute on function public.search_canonical_cities(text,uuid) to authenticated;

do $verify$
begin
  if has_function_privilege('anon','public.search_canonical_cities(text,uuid)','execute') then
    raise exception 'anon can call search_canonical_cities';end if;
  -- Runs the query once, so a missing column fails here and not in the editor.
  perform * from public.search_canonical_cities('Geneva, AL');
end $verify$;
