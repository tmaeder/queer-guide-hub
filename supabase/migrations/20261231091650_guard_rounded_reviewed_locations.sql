-- Apply the venue replay tolerance to reviewed event and organization pins.
-- Keep all eight context fields exact, including parent, postal code and event start.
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
  cross join lateral (select r.details->'rejected_location_v1' as pin) p
  where r.entity_type=tg_argv[0] and r.entity_id=new.id
    and r.review_type='city_link_corrected' and r.status='resolved'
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
