create or replace function api_private.keep_reviewed_location()
returns trigger language plpgsql set search_path='' as $fn$
declare
 label text;
 parent_id uuid;
 starts numeric;
 pin_context text;
begin
 if tg_argv[0]='event' then
  label:=new.title;
  parent_id:=new.venue_id;
  starts:=extract(epoch from new.start_date);
  -- Only suppress a reviewed return from city-only precision, never a new location.
  if old.latitude is null and old.longitude is null then
   pin_context:=md5(jsonb_build_array(new.data_source,new.external_id,new.city,new.city_raw,new.city_place_id,
     new.venue_name,new.description,new.organizer_id,new.status)::text);
  end if;
 else
  label:=new.name;
  parent_id:=new.primary_venue_id;
 end if;
 if exists (
  select from public.review_queue r
  cross join lateral (select r.details->'rejected_location_v1' as pin) p
  where r.entity_type=tg_argv[0] and r.entity_id=new.id
    and r.status='resolved'
    and (r.review_type='city_link_corrected'
      or (r.review_type='city_link_conflict' and r.details->>'reviewed_event_context'=pin_context))
    and r.details ? 'rejected_location_v1'
    and case when jsonb_typeof(pin)='array' and jsonb_typeof(pin->8)='number'
              and jsonb_typeof(pin->9)='number' then
      (pin - 9 - 8)=jsonb_build_array(label,new.address,new.city_id,new.country_id,
        new.state,new.postal_code,parent_id,starts)
      and round((pin->>8)::numeric,5)=round(new.latitude::numeric,5)
      and round((pin->>9)::numeric,5)=round(new.longitude::numeric,5)
    else false end
 ) then
  new.latitude:=old.latitude;
  new.longitude:=old.longitude;
 end if;
 return new;
end $fn$;
