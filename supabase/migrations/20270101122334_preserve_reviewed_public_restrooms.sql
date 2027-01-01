-- The same rest area can arrive with a stale city link or a stale map pin.
-- Accept the correction only for a reviewed pair and the original sole source.
create function api_private.keep_reviewed_public_restroom()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  receipt text := api_private.reviewed_location_key('venues',to_jsonb(old)) || ':' ||
                  api_private.reviewed_location_key('venues',to_jsonb(new));
begin
  if exists (
    select from public.review_queue q
    join public.venue_sources s on s.venue_id=q.entity_id
    where q.entity_type='venue' and q.entity_id=old.id
      and q.review_type='city_link_conflict' and q.status='resolved'
      and (q.details->'verified_transitions') ? receipt
      and s.is_primary and s.source_slug=old.data_source
      and q.details->>'verified_source'=s.payload_hash
      and not exists (select from public.venue_sources other
                      where other.venue_id=old.id and other.id<>s.id)
  ) then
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
revoke all on function api_private.keep_reviewed_public_restroom() from public,anon,authenticated;

create trigger a000_keep_reviewed_public_restroom
before update of city_id,city,state,postal_code,latitude,longitude on public.venues
for each row when (current_user='service_role' and old.data_source='refuge-restrooms'
  and old.data_source=new.data_source and old.country_id=new.country_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.organization_id is null and new.organization_id is null
  and not old.safety_gated and not new.safety_gated
  and not old.gated_location_private and not new.gated_location_private
  and (old.city_id,old.city,old.state,old.postal_code,old.latitude,old.longitude)
      is distinct from (new.city_id,new.city,new.state,new.postal_code,new.latitude,new.longitude))
execute function api_private.keep_reviewed_public_restroom();
