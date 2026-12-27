-- together krefeld: coordinates from the official NRW house-number register.
--
-- 99991798290195 left them to the forward geocoder, which has been switched off
-- (PHOTON_MODE=retired). Its replacement, the daily Overture address run
-- (scripts/data-quality/open-geocoding), cannot match this row: the row has a
-- postcode, the matcher then requires the same postcode on the address point,
-- and Overture's NRW dataset (de/nw/statewide) carries none.
--
-- The point is unambiguous: Overture release 2026-12-16.0 has exactly one
-- "Neue Linner Straße 61" in Krefeld (id fa06529b-19f7-48c0-b62e-175030589b10,
-- licence DL-DE-ZERO-2.0). Fill only, guarded on the address it belongs to.

do $mig$
begin
  perform set_config('app.actor', 'migration:99991798363517_together_krefeld_coordinates', true);

  update public.venues
     set latitude = 51.333113,
         longitude = 6.569940,
         enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('geocode',
           jsonb_build_object('state', 'accepted', 'source', 'overture-addresses', 'release', '2026-12-16.0',
                              'id', 'fa06529b-19f7-48c0-b62e-175030589b10', 'dataset', 'de/nw/statewide',
                              'license', 'DL-DE-ZERO-2.0', 'at', '2026-12-27T09:30:00Z'))
   where slug = 'together-krefeld' and duplicate_of_id is null
     and latitude is null and longitude is null
     and address = 'Neue Linner Str. 61';
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where slug = 'together-krefeld' and duplicate_of_id is null
                and address = 'Neue Linner Str. 61'
                and (latitude is null or longitude is null)) then
    raise exception 'krefeld: together krefeld still lacks coordinates';
  end if;
end
$verify$;
