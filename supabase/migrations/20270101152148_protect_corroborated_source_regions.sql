-- Preserve only a verified state transition with unchanged primary sources.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.keep_verified_import_region()'::regprocedure);
 anchor constant text:=$old$'verified_region_228')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then
   raise exception 'Unexpected region receipt guard';
 end if;
 execute replace(src,anchor,$new$'verified_region_228','verified_region_167')$new$);
end $patch$;
