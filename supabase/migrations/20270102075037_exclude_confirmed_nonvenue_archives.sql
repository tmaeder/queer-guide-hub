-- Respect the standard non-venue decision as well as legacy dispositions.
-- Restoring a venue must immediately re-enable location checks.
do $patch$
declare
  src text := pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure);
  anchor constant text := $old$v.enrichment_status#>>'{disposition,state}' is distinct from 'archived_non_venue'$old$;
begin
  if array_length(string_to_array(src,anchor),1) <> 2 or position('{nonvenue_candidate,status}' in src)>0 then
    raise exception 'Unexpected city conflict scanner';
  end if;
  execute replace(src,anchor,anchor || $filter$
        and v.enrichment_status#>>'{nonvenue_candidate,status}' is distinct from 'confirmed'$filter$);
end $patch$;
