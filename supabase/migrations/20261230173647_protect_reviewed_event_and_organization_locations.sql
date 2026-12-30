-- Only an explicit rejection for this exact record and location can block a replay.
create or replace function api_private.keep_reviewed_location()
returns trigger language plpgsql set search_path='' as $fn$
declare
 label text;
 parent_id uuid;
 starts numeric;
begin
 if tg_argv[0]='event' then
  label:=new.title;
  parent_id:=new.venue_id;
  starts:=extract(epoch from new.start_date);
 else
  label:=new.name;
  parent_id:=new.primary_venue_id;
 end if;
 if exists (
  select from public.review_queue r
  where r.entity_type=tg_argv[0] and r.entity_id=new.id
    and r.review_type='city_link_corrected' and r.status='resolved'
    and r.details ? 'rejected_location_v1'
    and r.details->'rejected_location_v1'=jsonb_build_array(
      label,new.address,new.city_id,new.country_id,new.state,new.postal_code,
      parent_id,starts,new.latitude::float8,new.longitude::float8)
 ) then
  new.latitude:=old.latitude;
  new.longitude:=old.longitude;
 end if;
 return new;
end $fn$;
revoke all on function api_private.keep_reviewed_location() from public,anon,authenticated;

create or replace trigger a00_keep_reviewed_location
before update of latitude,longitude on public.events
for each row when (
 current_user='service_role' and new.duplicate_of_id is null
 and not new.safety_gated and not new.gated_location_private
 and new.latitude is not null and new.longitude is not null
 and (old.latitude is distinct from new.latitude or old.longitude is distinct from new.longitude)
 and (old.latitude is null)=(old.longitude is null)
 and new.city_id=old.city_id and new.country_id=old.country_id
 and new.address is not distinct from old.address
 and new.state is not distinct from old.state
 and new.postal_code is not distinct from old.postal_code
 and new.title is not distinct from old.title
 and new.venue_id is not distinct from old.venue_id
 and new.start_date is not distinct from old.start_date
) execute function api_private.keep_reviewed_location('event');

create or replace trigger a00_keep_reviewed_location
before update of latitude,longitude on public.organizations
for each row when (
 current_user='service_role' and new.duplicate_of_id is null
 and not new.safety_gated and not new.gated_location_private
 and new.latitude is not null and new.longitude is not null
 and (old.latitude is distinct from new.latitude or old.longitude is distinct from new.longitude)
 and (old.latitude is null)=(old.longitude is null)
 and new.city_id=old.city_id and new.country_id=old.country_id
 and new.address is not distinct from old.address
 and new.state is not distinct from old.state
 and new.postal_code is not distinct from old.postal_code
 and new.name is not distinct from old.name
 and new.primary_venue_id is not distinct from old.primary_venue_id
) execute function api_private.keep_reviewed_location('organization');
