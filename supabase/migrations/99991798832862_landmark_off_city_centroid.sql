-- Two landmarks sat exactly on their city's centre point instead of the site
-- (already corrected on prod by hand; this records it and re-runs as a no-op).
-- Coordinates from OpenStreetMap; guarded on the old position.
do $coords$ begin
  perform set_config('app.actor', 'migration:landmark_off_city_centroid', true);
  -- The triangle is in West Hollywood (its own city row), not Los Angeles.
  update public.geo_places g set
    parent_id = c.id, parent_type = 'city', latitude = 34.0910523, longitude = -118.3657433
  from public.cities c
  where g.slug = 'matthew-shepard-human-rights-triangle' and g.place_type = 'landmark'
    and c.slug = 'west-hollywood' and c.duplicate_of_id is null
    and abs(g.latitude - 34.0522) < 0.0005 and abs(g.longitude + 118.2437) < 0.0005;
  update public.geo_places g set latitude = 33.8311746, longitude = -116.5462202
  from public.cities c
  where g.slug = 'palm-springs-pride-monument' and g.place_type = 'landmark' and c.id = g.city_id
    and abs(g.latitude - c.latitude) < 0.0005 and abs(g.longitude - c.longitude) < 0.0005;
end $coords$;
