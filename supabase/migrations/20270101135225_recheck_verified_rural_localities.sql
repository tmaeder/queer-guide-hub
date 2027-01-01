-- A verified administrative area can extend far beyond the town centre.
-- Keep the normal distance threshold. Recheck on changed source or city data.
create function api_private.rural_distance_context(venue uuid)
returns text language sql stable strict security invoker set search_path='' as $$
 select md5(jsonb_build_array(api_private.reviewed_location_key('venues',to_jsonb(v)),
   c.name,c.latitude,c.longitude,c.region_code,
   jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id))::text)
 from public.venues v join public.venue_sources s on s.venue_id=v.id
 join public.cities c on c.id=v.city_id and c.country_id=v.country_id
 where v.id=venue and v.review_status='approved' and v.duplicate_of_id is null
   and not v.safety_gated and not v.gated_location_private
   and c.duplicate_of_id is null and c.shell_status='real' and c.name=v.city
 group by v.id,c.id
 having count(*)=count(nullif(s.payload_hash,'')) and bool_or(s.is_primary and s.source_slug=v.data_source)
$$;
revoke all on function api_private.rural_distance_context(uuid) from public,anon,authenticated,service_role;

do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:=$old$and (not q.details ? 'postal_context_v1'$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position('rural_context_v1' in src)>0
 then raise exception 'Unexpected city review resolver';end if;
 execute replace(src,anchor,$new$and (not q.details ? 'rural_context_v1' or
      (s.kind='venue' and s.issue='distant city' and not s.restricted
       and q.details->>'rural_context_v1'=api_private.rural_distance_context(s.entity)))
    $new$||anchor);
end $patch$;

create trigger a000_keep_reviewed_rural_location
before update of timezone,city_place_id,city_id,city,city_raw,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source in ('gayout','unknown')
  and old.review_status=new.review_status and old.review_status='approved'
  and old.data_source=new.data_source and old.country_id=new.country_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.timezone,old.city_place_id,old.city_id,old.city,old.city_raw,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.timezone,new.city_place_id,new.city_id,new.city,new.city_raw,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_city_link();
