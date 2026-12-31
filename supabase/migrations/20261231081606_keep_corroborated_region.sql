-- Region-only corrections backed by provider state and administrative polygons.
-- Retain the existing source hash and identity checks on identical reimports.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure);
 anchor constant text:=$old$'verified_admin_263')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then
  raise exception 'Unexpected region receipt guard';
 end if;
 execute replace(src,anchor,$new$'verified_admin_263','verified_region_238')$new$);
end $patch$;
