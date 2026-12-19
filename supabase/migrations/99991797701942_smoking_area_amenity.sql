-- New amenity term: smoking-area (2026-12-19).
--
-- The vocabulary had smoke-free and nothing for the opposite question, which
-- matters wherever indoor smoking is banned (Ireland, Germany, …): whether a
-- venue has a place to smoke. One term, `smoking-area`, covers a designated
-- area indoors or outside. It does not contradict smoke-free: "smoke-free
-- inside, smoking area outside" is the common case, so `contradicts` stays
-- NULL.
--
-- Icon: the transit icon set has no cigarette glyph (CigaretteOff is the
-- generic "blocked" mark), so the term uses Wind until one is drawn. Wind is
-- registered in src/lib/amenityIcons.ts in the same change.
--
-- First use: The Boilerhouse, Dublin (b40fd0ab-…), whose Google Maps listing
-- names a smoking area on the first floor. Array union, so this composes with
-- the separate PR that adds its other amenities, in either order.

insert into public.amenities (name, slug, kind, icon_name, category_scope, sort_order, is_active) values
  ('Smoking area', 'smoking-area', 'amenity', 'Wind', array['all'], 51, true)
on conflict (slug) do update set
  name           = excluded.name,
  kind           = excluded.kind,
  icon_name      = excluded.icon_name,
  category_scope = excluded.category_scope,
  is_active      = excluded.is_active;

do $$
begin
  perform set_config('app.actor', 'migration:99991797701942_smoking_area_amenity', true);

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array['smoking-area']) order by 1)
   where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
     and duplicate_of_id is null
     and not (coalesce(amenities, '{}') @> array['smoking-area']);
end
$$;

do $verify$
begin
  if not exists (select 1 from public.amenities
                  where slug = 'smoking-area' and is_active and kind = 'amenity') then
    raise exception 'smoking-area: vocabulary row missing';
  end if;

  if exists (select 1 from public.venues
              where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116' and duplicate_of_id is null)
     and not exists (select 1 from public.venues
                      where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
                        and amenities @> array['smoking-area']) then
    raise exception 'smoking-area: Boilerhouse not tagged';
  end if;
end
$verify$;
