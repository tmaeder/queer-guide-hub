-- A cruise event's venue_name must not be its ship.
--
-- 99991797070258 (Spartacus Cruise) stored venue_name = 'Vasco da Gama' on
-- every sailing. The event page shows venue_name beside a map pin as the
-- place to travel to, so the "Getting there" section and the masthead read
-- "Vasco da Gama" as if it were a location. The ship already lives on
-- cruise_sailings.ship_name, and the event page now shows it as the ship and
-- shows the embarkation port as the place.
--
-- Scope: only events whose venue_name equals their own sailing's ship_name
-- (case and surrounding space ignored). A cruise whose venue_name names a
-- real place (a pier, a terminal) is untouched.

update public.events e
   set venue_name = null
  from public.cruise_sailings cs
 where cs.event_id = e.id
   and e.event_type = 'cruise'
   and nullif(btrim(cs.ship_name), '') is not null
   and lower(btrim(e.venue_name)) = lower(btrim(cs.ship_name));

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.events e
    join public.cruise_sailings cs on cs.event_id = e.id
   where nullif(btrim(cs.ship_name), '') is not null
     and lower(btrim(e.venue_name)) = lower(btrim(cs.ship_name));
  if v_bad <> 0 then
    raise exception 'cruise_venue_name_not_ship: % cruise events still name their ship as venue', v_bad;
  end if;
end
$verify$;
