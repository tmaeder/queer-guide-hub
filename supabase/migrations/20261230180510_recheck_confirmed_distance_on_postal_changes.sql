-- Keep distance confirmations valid only for the reviewed postal context.
-- The existing evidence already includes city, region and coordinates.
create function api_private.distance_postal_context(kind text, entity uuid)
returns text language sql stable strict security invoker set search_path='' as $fn$
 select md5(jsonb_build_array(v.name,v.address,v.postal_code,v.website)::text)
 from public.venues v where kind='venue' and v.id=entity
   and not v.safety_gated and not v.gated_location_private and v.duplicate_of_id is null
 union all
 select md5(jsonb_build_array(e.title,e.address,e.postal_code,e.website,e.venue_id,extract(epoch from e.start_date))::text)
 from public.events e where kind='event' and e.id=entity
   and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
$fn$;
revoke all on function api_private.distance_postal_context(text,uuid) from public,anon,authenticated,service_role;
do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:=$old$and not q.details ? 'auto_closed');$old$;
 replacement text:=$new$and not q.details ? 'auto_closed'
    and (not q.details ? 'postal_context_v1'
         or q.details->>'postal_context_v1'=api_private.distance_postal_context(s.kind,s.entity)));$new$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position('postal_context_v1' in src)>0
 then raise exception 'Unexpected city review resolver';end if;
 execute replace(src,anchor,replacement);
end $patch$;
