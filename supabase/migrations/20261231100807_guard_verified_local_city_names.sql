-- Some feeds restore only the old label while keeping the corrected city ID.
-- Require a venue-specific, source-bound receipt for that exact payload.
do $patch$
declare
  src text := pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure);
  anchor constant text := $old$q.details->>'rule'='verified_location_221'$old$;
begin
  if array_length(string_to_array(src,anchor),1) <> 2 then
    raise exception 'Unexpected location receipt guard';
  end if;
  execute replace(src,anchor,$new$q.details->>'rule'='verified_location_221'
     or (q.details->>'rule'='verified_local_name_199' and q.entity_type='venue'
         and q.details->>'linked_city'=new.city and old.city<>new.city)$new$);
end $patch$;

create or replace trigger a0_keep_verified_location_replay before update of state,city_id,city on public.venues
 for each row when (current_user='service_role' and (old.state<>new.state or old.city_id<>new.city_id or old.city<>new.city)
  and old.data_source in ('gays-cruising','gayout','spartacus','planet-randy','outxout')
  and old.data_source=new.data_source and old.external_id=new.external_id and old.name=new.name
  and old.country_id=new.country_id and old.city_place_id is not distinct from new.city_place_id
  and old.duplicate_of_id is null and new.duplicate_of_id is null
  and old.safety_gated and new.safety_gated and old.gated_location_private and new.gated_location_private
  and old.address is null and new.address is null and old.postal_code is null and new.postal_code is null
  and old.city_raw is null and new.city_raw is null)
 execute function api_private.keep_verified_location_replay();
