-- Block only a recorded rollback. A different point or changed settlement
-- identity needs a fresh assessment.
create function api_private.keep_verified_city_point()
returns trigger language plpgsql security invoker set search_path='' as $$
declare proof jsonb := old.field_provenance->'verified_settlement';
begin
  if proof->'point'=jsonb_build_array(old.latitude,old.longitude)
    and proof->'rejected_point'=jsonb_build_array(new.latitude,new.longitude)
    and proof->>'geonames_id'=old.geonames_id::text
    and proof->>'region'=old.region_code and proof->>'locality'=old.name
    and new.field_provenance->'verified_settlement'=proof then
    new.latitude:=old.latitude;
    new.longitude:=old.longitude;
  end if;
  return new;
end $$;
revoke all on function api_private.keep_verified_city_point() from public,anon,authenticated;
create trigger a000_keep_verified_city_point before update of latitude,longitude on public.cities
for each row when (current_user='service_role' and old.duplicate_of_id is null and new.duplicate_of_id is null
 and old.country_id=new.country_id and old.region_code=new.region_code and old.geonames_id=new.geonames_id
 and old.name=new.name and (old.latitude,old.longitude) is distinct from (new.latitude,new.longitude))
execute function api_private.keep_verified_city_point();

-- Leave explicit manual reviews unlinked until the importer has new evidence.
create function api_private.keep_unverified_venue_unlinked()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from public.review_queue q where q.entity_type='venue' and q.entity_id=old.id
    and q.review_type='verify_venue_location' and q.status='pending'
    and q.details->>'previous_city_id'=new.city_id::text
    and (q.details->'rejected_location') ? api_private.reviewed_location_key('venues',to_jsonb(new))) then
    new.city_id:=null;
  end if;
  return new;
end $$;
revoke all on function api_private.keep_unverified_venue_unlinked() from public,anon,authenticated;
create trigger a000_keep_unverified_venue_unlinked before update of city_id on public.venues
for each row when (current_user='service_role' and old.city_id is null and new.city_id is not null
 and old.needs_attention and new.needs_attention and old.website is not distinct from new.website
 and old.duplicate_of_id is null and new.duplicate_of_id is null
 and not old.safety_gated and not new.safety_gated and not old.gated_location_private and not new.gated_location_private)
execute function api_private.keep_unverified_venue_unlinked();
