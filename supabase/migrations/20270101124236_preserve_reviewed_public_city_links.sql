-- Match the entire source set, including secondary evidence.
create function api_private.keep_reviewed_public_city_link()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  receipt text := api_private.reviewed_location_key('venues',to_jsonb(old)) || ':' ||
                  api_private.reviewed_location_key('venues',to_jsonb(new));
begin
  if exists (
    select from public.review_queue q
    where q.entity_type='venue' and q.entity_id=old.id
      and q.review_type='city_link_conflict' and q.status='resolved'
      and (q.details->'verified_transitions') ? receipt
      and q.details->>'verified_sources'=(
        select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
        from public.venue_sources s where s.venue_id=old.id
        having count(*)=count(nullif(s.payload_hash,'')) and bool_or(s.is_primary and s.source_slug=old.data_source)
      )
  ) then
    new.city_place_id:=old.city_place_id;
    new.city_id:=old.city_id;
    new.city:=old.city;
    new.city_raw:=old.city_raw;
    new.state:=old.state;
    new.postal_code:=old.postal_code;
    new.address:=old.address;
    new.latitude:=old.latitude;
    new.longitude:=old.longitude;
    new.timezone:=old.timezone;
  end if;
  return new;
end $$;
revoke all on function api_private.keep_reviewed_public_city_link() from public,anon,authenticated;

create trigger a000_keep_reviewed_public_city_link
before update of city_place_id,city_id,city,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source ='nude-places'
  and old.data_source=new.data_source and old.country_id=new.country_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.city_place_id,old.city_id,old.city,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.city_place_id,new.city_id,new.city,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_city_link();
