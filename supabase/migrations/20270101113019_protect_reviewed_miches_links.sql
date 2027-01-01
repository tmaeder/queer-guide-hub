-- Match only explicitly reviewed transitions. Include both endpoints so a
-- subsequent editorial correction or a changed import invalidates the receipt.
create function api_private.reviewed_location_key(kind text, j jsonb)
returns text language sql immutable security invoker set search_path='' as $$
 select md5(jsonb_build_array(kind,j->'id',j->'name',j->'title',j->'data_source',
   j->'external_id',j->'primary_venue_id',j->'organization_id',j->'organizer_id',
   j->'venue_id',j->'start_date',j->'country_id',j->'city_id',j->'city',
   j->'city_raw',j->'city_place_id',j->'state',j->'postal_code',j->'address',
   j->'latitude',j->'longitude',j->'timezone',j->'safety_gated',
   j->'gated_location_private',j->'duplicate_of_id')::text)
$$;
revoke all on function api_private.reviewed_location_key(text,jsonb) from public,anon,authenticated;
grant execute on function api_private.reviewed_location_key(text,jsonb) to service_role;

create function api_private.keep_reviewed_location_transition()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  anchor uuid;
  receipt text;
begin
  case tg_argv[0]
    when 'venues' then anchor:=old.organization_id;
    when 'events' then anchor:=new.city_id;
    else anchor:=old.id;
  end case;
  receipt:=api_private.reviewed_location_key(tg_argv[0],to_jsonb(old)) || ':' ||
           api_private.reviewed_location_key(tg_argv[0],to_jsonb(new));
  if exists (
    select from public.review_queue q
    where q.entity_id=anchor and q.entity_type=tg_argv[1]
      and q.review_type='city_link_conflict' and q.status='resolved'
      and (q.details->'verified_transitions') ? receipt
  ) then
    new.city_id:=old.city_id;
    new.state:=old.state;
    new.postal_code:=old.postal_code;
    new.address:=old.address;
    new.latitude:=old.latitude;
    new.longitude:=old.longitude;
    if tg_argv[0]<>'organizations' then new.city:=old.city; end if;
    if tg_argv[0]<>'hotels' then new.city_raw:=old.city_raw; end if;
  end if;
  return new;
end $$;
revoke all on function api_private.keep_reviewed_location_transition() from public,anon,authenticated;

create trigger a000_reviewed_location_transition before update of city_id,state,postal_code on public.hotels
for each row when (current_user='service_role' and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and old.data_source='bareinspiration' and old.data_source=new.data_source
  and (old.city_id,old.state,old.postal_code) is distinct from (new.city_id,new.state,new.postal_code))
execute function api_private.keep_reviewed_location_transition('hotels','hotel');
create trigger a000_reviewed_location_transition before update of city_id,state,postal_code on public.venues
for each row when (current_user='service_role' and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and old.data_source='bareinspiration' and old.data_source=new.data_source
  and (old.city_id,old.state,old.postal_code) is distinct from (new.city_id,new.state,new.postal_code))
execute function api_private.keep_reviewed_location_transition('venues','organization');
create trigger a000_reviewed_location_transition before update of city_id,state,postal_code on public.organizations
for each row when (current_user='service_role' and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and old.primary_venue_id=new.primary_venue_id
  and (old.city_id,old.state,old.postal_code) is distinct from (new.city_id,new.state,new.postal_code))
execute function api_private.keep_reviewed_location_transition('organizations','organization');
create trigger a000_reviewed_location_transition before update of city_id,state,postal_code on public.events
for each row when (current_user='service_role' and old.duplicate_of_id is null and new.duplicate_of_id is null
  and not old.safety_gated and not new.safety_gated
  and old.data_source='gaycities' and old.data_source=new.data_source
  and (old.city_id,old.state,old.postal_code) is distinct from (new.city_id,new.state,new.postal_code))
execute function api_private.keep_reviewed_location_transition('events','city');
