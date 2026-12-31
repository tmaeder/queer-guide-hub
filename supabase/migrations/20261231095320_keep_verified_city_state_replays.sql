-- A stale city may also overwrite the state. Still require an exact receipt
-- covering both locations and the complete source set.
do $patch$
declare
  src text := pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure);
  anchor constant text := $old$and old.city_id<>new.city_id and old.state=new.state$old$;
begin
  if array_length(string_to_array(src,anchor),1) <> 2 then
    raise exception 'Unexpected municipality receipt guard';
  end if;
  execute replace(src,anchor,$new$and old.city_id<>new.city_id
         and (old.state=new.state or exists (
           select from public.cities rejected
           where rejected.id=new.city_id and rejected.country_id=old.country_id
             and rejected.name=new.city and rejected.region_name=new.state
             and rejected.shell_status='real' and rejected.duplicate_of_id is null
         ))$new$);
end $patch$;
