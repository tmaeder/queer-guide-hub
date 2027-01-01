-- Archived data products have no physical city. Restoration re-enables checks.
do $patch$
declare
  src text := pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure);
  anchor constant text := 'from public.venues v where v.duplicate_of_id is null';
begin
  if array_length(string_to_array(src,anchor),1) <> 2 then
    raise exception 'Unexpected city conflict scanner';
  end if;
  execute replace(src,anchor,anchor || $filter$
    and case when v.review_status='archived'
      then v.enrichment_status#>>'{disposition,state}' is distinct from 'archived_non_venue'
      else true end$filter$);
end $patch$;
