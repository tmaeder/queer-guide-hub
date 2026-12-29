-- Keep the country containment check and 25 km border guard. geo_country_at
-- also computes a nearest polygon on a miss, which this trigger discards.
do $patch$
declare
  def text := pg_get_functiondef('public.assert_entity_location_consistency()'::regprocedure);
  anchor constant text := 'select iso_a2 into point_code from public.geo_country_at(new.latitude::numeric,new.longitude::numeric,0) where match_kind=''contains'' limit 1;';
  fast constant text := $fast$if tg_table_name='venues' and tg_op='UPDATE'
    and new.city_id is distinct from old.city_id
    and new.country_id=old.country_id
    and new.latitude=old.latitude and new.longitude=old.longitude then
   -- Only containment matters here. Avoid the unused geography nearest search.
   select b.iso_a2 into point_code from public.geo_boundaries b
    where b.boundary_kind='country' and b.iso_a2 is not null
      and extensions.st_intersects(b.geom,extensions.st_setsrid(
        extensions.st_makepoint(new.longitude::numeric::float8,new.latitude::numeric::float8),4326))
    limit 1;
 else
   $fast$;
begin
  if strpos(def,fast)>0 then return; end if;
  if length(def)-length(replace(def,anchor,''))<>length(anchor) then
    raise exception 'Unexpected country check in location trigger';
  end if;
  execute replace(def,anchor,fast||anchor||' end if;');
end
$patch$;
