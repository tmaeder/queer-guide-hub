-- backfill-cities-images (#6054) set Maní (CO) to its Wikipedia locator map, an SVG, as
-- the city cover. A map is not a photo of the place. Clear it; the refill now skips SVGs
-- and searches again. Guarded on the exact URL it wrote.
update public.cities set image_url = null, updated_at = now()
 where id = '2c0753ba-4f0f-4a55-b54e-53f2d3132ed7'
   and image_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/94/Colombia_-_Casanare_-_Man%C3%AD.svg/1280px-Colombia_-_Casanare_-_Man%C3%AD.svg.png';

do $verify$ begin
 if exists(select 1 from public.cities where duplicate_of_id is null and field_provenance#>>'{image_url,source}'='wikipedia'
           and image_url ~* '\.svg(\.png)?$') then
  raise exception 'a city cover is still an SVG from the Wikipedia refill';
 end if;
end $verify$;
