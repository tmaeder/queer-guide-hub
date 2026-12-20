-- OSM uses tourism=museum and amenity=fast_food for these primary venue
-- functions. Feed the typed values into the existing category resolver.
do $patch$
declare
  definition text := pg_get_functiondef('public.venue_source_category(text,jsonb)'::regprocedure);
  osm_token constant text := $a$token := 'osm:' || coalesce(m->>'osm_amenity',m->'osm_tags'->>'amenity');$a$;
  restaurant constant text := $a$WHEN 'osm:restaurant' THEN 'restaurant'$a$;
begin
  if strpos(definition,osm_token)=0 or strpos(definition,restaurant)=0 then
    raise exception 'Unexpected OSM category mapping';
  end if;
  definition := replace(definition,osm_token,$b$token := 'osm:' || coalesce(
      nullif(m->>'osm_amenity',''),nullif(m->'osm_tags'->>'amenity',''),
      case when m->'osm_tags'->>'tourism'='museum' then 'museum' end);$b$);
  execute replace(definition,restaurant,restaurant || $b$
    WHEN 'osm:fast_food' THEN 'restaurant'
    WHEN 'osm:museum' THEN 'gallery'$b$);
end $patch$;

do $verify$
begin
  if public.venue_source_category('osm','{"normalized":{"metadata":{"osm_tags":{"tourism":"museum"}}}}') is distinct from 'gallery'
    or public.venue_source_category('osm','{"normalized":{"metadata":{"osm_amenity":"fast_food"}}}') is distinct from 'restaurant'
    or public.venue_source_category('osm','{"normalized":{"metadata":{"osm_amenity":"cafe","osm_tags":{"tourism":"museum"}}}}') is distinct from 'cafe'
    or public.venue_source_category('osm','{"normalized":{"metadata":{"osm_tags":{"tourism":"attraction"}}}}') is not null
    or public.venue_source_category('osm','{"normalized":{"entityType":"event","metadata":{"osm_tags":{"tourism":"museum"}}}}') is not null then
    raise exception 'OSM category evidence contract failed';
  end if;
end $verify$;
