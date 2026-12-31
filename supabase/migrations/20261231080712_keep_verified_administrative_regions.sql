-- Keep the existing source-hash, entity, city and region checks on reimport.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure);
 anchor constant text:=$old$'verified_district_267')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then
  raise exception 'Unexpected region receipt guard';
 end if;
 execute replace(src,anchor,$new$'verified_district_267','verified_admin_263')$new$);
end $patch$;
