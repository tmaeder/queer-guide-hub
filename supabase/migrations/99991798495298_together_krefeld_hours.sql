-- together krefeld: opening hours.
--
-- Tue-Thu 17-22, Fri 17-23, from the operator's page
-- together-virtuell.de/en/aktuelles/oeffnungszeiten/; queere-jugend-nrw.de
-- gives the same times. Google differs (Sun 17-23, Tue-Thu 16-22, Fri closed),
-- which is why 99991798290195 left them empty. Ralf chose the operator's times
-- on 2026-12-28. Only fills an empty value.

do $hours$
begin
  perform set_config('app.actor', 'migration:99991798495298_together_krefeld_hours', true);
  update public.venues
     set hours = jsonb_build_object(
           'source', 'website',
           'display', 'Tue-Thu 17:00-22:00, Fri 17:00-23:00, Sat-Mon closed',
           'regular', jsonb_build_array(
             jsonb_build_object('day', 2, 'open', '1700', 'close', '2200'),
             jsonb_build_object('day', 3, 'open', '1700', 'close', '2200'),
             jsonb_build_object('day', 4, 'open', '1700', 'close', '2200'),
             jsonb_build_object('day', 5, 'open', '1700', 'close', '2300')),
           'observed_at', '2026-12-26T12:00:00Z')
   where slug = 'together-krefeld' and duplicate_of_id is null and hours is null;
end
$hours$;
