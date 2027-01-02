-- A US ZIP copied from an unchanged street address adds no location evidence.
-- Keep the full address in the digest. Conflicting or non-US postal codes still matter.
CREATE OR REPLACE FUNCTION api_private.distance_postal_context(kind text, entity uuid)
 RETURNS text
 LANGUAGE sql
 STABLE STRICT
 SET search_path TO ''
AS $function$
 select md5(jsonb_build_array(v.name,v.address,
    case when v.country='US' and v.postal_code ~ '^[0-9]{5}$'
      and v.address ~ '^.+, [^,]+, [A-Z]{2} [0-9]{5}, USA$'
      and right(v.address,10)=v.postal_code||', USA'
      then null else v.postal_code end,
    v.website)::text)
 from public.venues v where kind='venue' and v.id=entity
   and not v.safety_gated and not v.gated_location_private and v.duplicate_of_id is null
 union all
 select md5(jsonb_build_array(e.title,e.address,e.postal_code,e.website,e.venue_id,extract(epoch from e.start_date))::text)
 from public.events e where kind='event' and e.id=entity
   and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
$function$;
