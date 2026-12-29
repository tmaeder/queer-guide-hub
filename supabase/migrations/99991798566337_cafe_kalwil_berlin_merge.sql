-- Café Kalwil, Motzstraße 30, Berlin: two live rows for one café, merged at
-- Ralf's request on 2026-12-29. Same website and logo, same phone number (one
-- row stores it with a broken prefix), coordinates a few metres apart.
--
-- Kept: the Spartacus row (description, hours, correct phone). Its address held
-- the word "Cafes"; the street comes from the other row. That row's email names
-- a person and is not carried over. Undo with unmerge_venues(audit_id).

select set_config('app.actor', 'migration:99991798566337_cafe_kalwil_berlin_merge', true);

do $kalwil$
declare
  c_keep constant uuid := '49e8ed01-ab7a-4d6a-b01a-df6aff089b2c';
  c_drop constant uuid := 'f3ab67a1-d8cb-45da-9c48-47f1e608b769';
begin
  if exists (select 1 from public.venues k, public.venues d
              where k.id = c_keep and d.id = c_drop
                and k.duplicate_of_id is null and d.duplicate_of_id is null
                and k.city_id = d.city_id) then
    perform public._venue_merge_core(c_keep, c_drop, null);
  else
    raise notice 'skip Kalwil merge: a row is missing, moved or already merged';
  end if;

  update public.venues
     set name = 'Café Kalwil',
         address = case when address = 'Cafes' then 'Motzstraße 30' else address end,
         updated_at = now()
   where id = c_keep and duplicate_of_id is null
     and (name = 'Cafe Kalwil' or address = 'Cafes');
end
$kalwil$;
