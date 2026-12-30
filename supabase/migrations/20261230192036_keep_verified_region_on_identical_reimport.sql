-- Recheck both the provider evidence and the previous correction before
-- ignoring a replay. Never copy precise provider coordinates to the venue.
create function api_private.keep_verified_import_region()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare receipt text;
begin
 select md5(jsonb_build_array(old.id,old.city_id,old.country_id,old.external_id,
   old.state,new.state,jsonb_agg(s.payload_hash order by s.id))::text)
 into receipt from public.venue_sources s
 where s.venue_id=old.id and s.source_slug=old.data_source and s.is_primary
 having count(*)>0 and count(*)=count(s.payload_hash);
 if receipt is not null and exists (
   select from public.review_queue q
   where ((q.entity_type='city' and q.entity_id=old.city_id)
       or (q.entity_type='venue' and q.entity_id=old.id))
    and q.review_type='city_link_conflict' and q.status='resolved'
    and q.details->>'rule' in ('district_igac_287','gisco_lau_287')
    and (q.details->'region_receipts') ? receipt
 ) and exists (select from public.cities c where c.id=old.city_id and c.country_id=old.country_id
     and c.region_name=old.state and c.name=old.city and c.duplicate_of_id is null and c.shell_status='real')
 then new.state:=old.state;end if;
 return new;
end $fn$;
revoke all on function api_private.keep_verified_import_region() from public,anon,authenticated;
create trigger a0_keep_verified_import_region before update of state on public.venues
 for each row when (current_user='service_role' and old.state<>new.state
  and old.data_source='gays-cruising' and new.data_source=old.data_source
  and old.external_id=new.external_id and old.name=new.name
  and old.safety_gated and new.safety_gated and old.gated_location_private and new.gated_location_private
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.city=new.city and old.city_id=new.city_id and old.country_id=new.country_id
  and new.city_raw is null and new.address is null and new.postal_code is null
  and old.latitude=new.latitude and old.longitude=new.longitude)
 execute function api_private.keep_verified_import_region();
