-- 11 events stored their city text with a Swiss postcode in front ("8005 Zürich",
-- "3084 Wabern", "4132 Muttenz"), so event rails showed "8005 Zürich" and the
-- linked-city helper (accent/case differences only) correctly left it alone.
--
-- 1. Strip the leading 4-5 digit postcode from events.city.
-- 2. Link the 7 unlinked Zürich events to the Zurich city row. Two signals:
--    country CH and a Zürich-city postcode (8001/8005/8022). Muttenz has no
--    country or coordinates, so it is not linked. Wabern keeps its Köniz link.

do $fix$
declare
  v_zurich constant uuid := '35d1d772-8ce7-4c05-92a5-95ea7053b4bf';
  v_ch uuid;
begin
  select id into v_ch from public.countries where code = 'CH';

  update public.events e
  set city_id = v_zurich
  where e.duplicate_of_id is null
    and e.city_id is null
    and e.country_id = v_ch
    and e.city ~ '^80(0[1-9]|[1-5][0-9]) Z(ü|u)rich$'
    and exists (select 1 from public.cities c where c.id = v_zurich and c.country_id = v_ch);

  update public.events e
  set city = regexp_replace(e.city, '^[0-9]{4,5}\s+', '')
  where e.duplicate_of_id is null
    and e.city ~ '^[0-9]{4,5}\s+\S';
end
$fix$;

do $verify$
begin
  if exists (
    select 1 from public.events
    where duplicate_of_id is null and city ~ '^[0-9]{4,5}\s+\S'
  ) then
    raise exception 'events.city still starts with a postcode';
  end if;
end
$verify$;
