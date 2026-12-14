-- Match each catalogue name once per refresh, rather than rebuilding the same city pool for every source row.
set local lock_timeout='5s';
do $patch$
declare d text; anchor text:='with raw as materialized (%s), keyed as (';
begin
 d:=pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure);
 if position(anchor in d)=0 or position('api_private.review_venue_catalogue_context(e.city_id,e.country_id,e.venue_name)' in d)=0
 then raise exception 'Review context anchors changed';end if;
 d:=replace(d,anchor,$query$with raw as materialized (%s),
 venue_entities as materialized (
  select distinct (item->>'entity_id')::uuid id from raw where public.review_case_family(item)='venue'
 ), venue_events as materialized (
  select e.* from venue_entities ids cross join lateral (
   select e.id,e.venue_name,e.venue_id,e.city_id,e.country_id,e.website,e.ticket_url
   from public.events e where e.id=ids.id offset 0
  ) e
 ), venue_names as materialized (
  select distinct city_id,country_id,venue_name,
   pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(venue_name,''))),'[^a-z0-9]','','g') normalized_name
  from venue_events
 ), venue_cities as materialized (
  select distinct city_id,country_id from venue_names where city_id is not null and country_id is not null
 ), venue_catalogue as materialized (
  select v.* from venue_cities cities cross join lateral (
   select v.id,v.name,v.address,v.website,v.latitude,v.longitude,v.city_id,v.country_id,
    pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(v.name,''))),'[^a-z0-9]','','g') normalized_name
   from public.venues v where v.city_id=cities.city_id and v.country_id=cities.country_id
    and v.duplicate_of_id is null and v.closed_at is null offset 0
  ) v
 ), venue_matches as materialized (
  select names.city_id,names.country_id,names.venue_name,v.id,
   jsonb_build_object('id',v.id,'name',v.name,'address',v.address,'website',v.website,'latitude',v.latitude,'longitude',v.longitude) candidate,
   row_number() over(partition by names.city_id,names.country_id,names.venue_name
    order by (v.normalized_name=names.normalized_name) desc,extensions.similarity(v.name,names.venue_name) desc,v.id) ordinal
  from venue_names names join venue_catalogue v on v.city_id=names.city_id and v.country_id=names.country_id
  where v.normalized_name=names.normalized_name or extensions.similarity(v.name,names.venue_name)>=0.80
 ), venue_contexts as materialized (
  select city_id,country_id,venue_name,jsonb_agg(candidate order by id) context
  from venue_matches where ordinal<=6 group by city_id,country_id,venue_name
 ), keyed as ($query$);
 d:=replace(d,'api_private.review_venue_catalogue_context(e.city_id,e.country_id,e.venue_name)',
  'coalesce(vc.context,''[]''::jsonb)');
 anchor:=$old$left join lateral (
  select e.id,e.venue_name,e.venue_id,e.city_id,e.country_id,e.website,e.ticket_url from public.events e
  where public.review_case_family(raw.item)='venue' and e.id=(raw.item->>'entity_id')::uuid offset 0
 ) e on true$old$;
 if position(anchor in d)=0 then raise exception 'Review event lookup anchor changed';end if;
 execute replace(d,anchor,$new$left join venue_events e on public.review_case_family(raw.item)='venue' and e.id=(raw.item->>'entity_id')::uuid
 left join venue_contexts vc on vc.city_id=e.city_id and vc.country_id=e.country_id and vc.venue_name is not distinct from e.venue_name$new$);
end $patch$;

