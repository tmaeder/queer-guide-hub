-- Keep existing exact bounds, 25 km limit and same-name exclusions. The
-- bounding box lets PostGIS use cities_coord_knn_idx before computing distance.
do $patch$
declare
  source text := pg_get_functiondef('api_private.get_review_venue_location_only_context(uuid)'::regprocedure);
  bounds constant text := 'and abs(c.latitude-v.latitude)<.5 and abs(c.longitude-v.longitude)<1';
  prefilter constant text := $box$and extensions.st_makepoint(c.longitude::float8,c.latitude::float8)
       operator(extensions.&&) extensions.st_makeenvelope(
         v.longitude-1,v.latitude-0.5,v.longitude+1,v.latitude+0.5)
   $box$;
begin
  if position(prefilter in source)>0 then return; end if;
  if (length(source)-length(replace(source,bounds,''))) <> length(bounds) then
    raise exception 'Review venue city search bounds changed';
  end if;
  execute replace(source,bounds,prefilter||bounds);
end
$patch$;
