-- An event moved from Dublin to Ennis kept the coordinates and the postcode of
-- Dublin: the city was changed first, the venue was linked later, and neither
-- step touched the old position. The stored point was only Dublin's midpoint.
--
-- When the city of an event changes and the statement brings no new position:
--   the midpoint of the old city goes, whoever makes the change;
--   an exact position goes only on an edit by a person, and only if it is more
--   than 50 km from the new city. A corrected city with a right position, and
--   automatic relinking, lose nothing.
-- The new venue's position and postcode are taken over if it has them. Without a
-- position the event is marked and the location job looks the address up.

-- The trigger runs with the rights of the person who saves.
grant execute on function public.event_has_city_centroid(jsonb) to authenticated;

create or replace function public.event_place_moved()
returns trigger language plpgsql set search_path to '' as $function$
declare
  new_venue boolean := new.venue_id is not null and new.venue_id is distinct from old.venue_id;
  venue_city uuid;
  venue_lat numeric;
  venue_lng numeric;
  venue_postcode text;
  target uuid := new.city_id;
  city record;
  stand_in boolean;
  by_person boolean := current_user = 'authenticated';
  far boolean;
  dropped boolean := false;
begin
  if new_venue then
    select v.city_id, v.latitude, v.longitude, nullif(btrim(v.postal_code), '')
      into venue_city, venue_lat, venue_lng, venue_postcode
    from public.venues v where v.id = new.venue_id;
    target := coalesce(venue_city, target);
  end if;
  if old.city_id is null or target is null or target = old.city_id then return new; end if;
  select c.latitude, c.longitude into city from public.cities c where c.id = target;

  if new.latitude is not null and new.longitude is not null
     and new.latitude is not distinct from old.latitude and new.longitude is not distinct from old.longitude then
    stand_in := public.event_has_city_centroid(to_jsonb(old));
    far := city.latitude is null or city.longitude is null
      or public.haversine_m(new.latitude::numeric, new.longitude::numeric, city.latitude::numeric, city.longitude::numeric) > 50000;
    if stand_in or (by_person and far) then
      dropped := true;
      new.latitude := null;
      new.longitude := null;
      if venue_lat is not null and venue_lng is not null then
        new.latitude := venue_lat;
        new.longitude := venue_lng;
      end if;
    end if;
  end if;

  if by_person and nullif(btrim(new.postal_code), '') is not null
     and new.postal_code is not distinct from old.postal_code
     and position(lower(replace(new.postal_code, ' ', '')) in lower(replace(coalesce(new.address, ''), ' ', ''))) = 0 then
    if venue_postcode is not null then
      new.postal_code := venue_postcode;
    elsif dropped then
      new.postal_code := null;
    end if;
  end if;

  if dropped and new.latitude is null then
    new.enrichment_status := coalesce(new.enrichment_status, '{}'::jsonb) || jsonb_build_object('geography',
      jsonb_build_object('state', 'review', 'reason', 'moved_without_position',
        'from_city_id', old.city_id, 'to_city_id', target, 'at', now()));
  end if;
  return new;
end;
$function$;

drop trigger if exists a2_event_place_moved on public.events;
create trigger a2_event_place_moved before update of city_id, venue_id on public.events for each row
  when (new.duplicate_of_id is null
    and (old.city_id is distinct from new.city_id or old.venue_id is distinct from new.venue_id))
  execute function public.event_place_moved();

-- A verified address point ends the mark.
-- functiondef-assert-ok: anchors are counted in the exact text replace() rewrites; "already patched" checks strip comments
do $patch$
declare
  src text := pg_get_functiondef('public.apply_entity_location(text,uuid,text,jsonb,text)'::regprocedure);
  anchor text := '||$3'';';
begin
  if position('moved_without_position' in regexp_replace(src, '--[^' || chr(10) || ']*', '', 'g')) > 0 then return; end if;
  if (length(src) - length(replace(src, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'apply_entity_location changed: anchor not found once';
  end if;
  execute replace(src, anchor, '||$3,enrichment_status=case when t.enrichment_status#>>''''{geography,reason}''''=''''moved_without_position'''' then t.enrichment_status-''''geography'''' else t.enrichment_status end'';');
end;
$patch$;

do $repair$
begin
  perform set_config('app.actor', 'migration:event_move_drops_old_position', true);
  -- Midpoints of a city the event is no longer in. The hourly job fills in the
  -- midpoint of the right city, the location job looks for the address.
  update public.events e set latitude = null, longitude = null,
    enrichment_status = coalesce(e.enrichment_status, '{}'::jsonb) || jsonb_build_object('geography',
      jsonb_build_object('state', 'review', 'reason', 'moved_without_position', 'to_city_id', e.city_id, 'at', now()))
  from public.cities c
  where c.id = e.city_id and e.duplicate_of_id is null and e.latitude is not null and e.longitude is not null
    and c.latitude is not null and c.longitude is not null
    and public.event_has_city_centroid(jsonb_build_object('latitude', e.latitude, 'longitude', e.longitude,
      'field_provenance', e.field_provenance))
    and public.haversine_m(e.latitude::numeric, e.longitude::numeric, c.latitude::numeric, c.longitude::numeric) > 25000;
  -- The address names the venue's postcode, the field still holds another one.
  update public.events e set postal_code = v.postal_code
  from public.venues v
  where v.id = e.venue_id and e.duplicate_of_id is null and length(btrim(v.postal_code)) >= 4
    and nullif(btrim(e.postal_code), '') is not null and e.address = v.address
    and position(lower(replace(v.postal_code, ' ', '')) in lower(replace(e.address, ' ', ''))) > 0
    and position(lower(replace(e.postal_code, ' ', '')) in lower(replace(e.address, ' ', ''))) = 0;
end;
$repair$;
