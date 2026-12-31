-- Preserve verified state corrections only for identical source receipts.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure);
 anchor constant text:=$old$'verified_region_238')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Unexpected receipt guard';end if;
 execute replace(src,anchor,$new$'verified_region_238','verified_region_228')$new$);
end $patch$;

-- A rejected namesake can bring its city centre along with its ID.
-- Restore only an exact centre-to-centre replay, preserving independent points.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.keep_state_matched_city()'::regprocedure);
 anchor constant text:='then new.city_id:=old.city_id;end if;';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Unexpected namesake guard';end if;
 execute replace(src,anchor,$new$then
  if exists(select from public.cities c where c.id=old.city_id
     and c.latitude=old.latitude and c.longitude=old.longitude)
   and exists(select from public.cities c where c.id=new.city_id
     and c.latitude=new.latitude and c.longitude=new.longitude) then
   new.latitude:=old.latitude;
   new.longitude:=old.longitude;
  end if;
  new.city_id:=old.city_id;
 end if;$new$);
end $patch$;
