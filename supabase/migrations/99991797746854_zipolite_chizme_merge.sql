-- ChiZme, Zipolite (Oaxaca, MX): merge the duplicate and fill from its Google
-- Maps listing (screenshots sent by the site owner on 2026-12-19).
--
-- Two live rows for one bar:
--   bb8eaca6-… "ChiZme"      outxout,     Callejón Privada Huisache (current)
--   c2339f63-… "Chizme Bar"  tripadvisor, Calle Mangle, filed under
--                            "San Pedro Pochutla" (the old address)
-- The listing carries a "NEW LOCATION … Callejón Huisache" banner: the bar
-- moved, and the two rows are its old and new address, ~150 m apart. Keep
-- bb8eaca6 (current address), merge c2339f63 into it. Reversible with
-- unmerge_venues(audit_id).
--
-- Filled on the kept row, each guarded on the current value:
--   description  generated stub -> from the listing (cocktail bar billed as a
--                nude bar; martinis, margaritas, negronis, wide spirits list;
--                live events)
--   postal_code  70804 -> 70904 (the listing's address)
--   hours        was NULL; daily 18:00-23:00
--   amenities    + cocktails, full-bar, happy-hour, outdoor-seating
--   tags         + trans-friendly (listing: safe place for trans people)
-- Accessibility goes to review only: no wheelchair-accessible entrance,
-- unisex toilet.
--
-- Not done here: Zipolite has no row in `cities`, so this bar and ~15 other
-- Zipolite venues carry city_id NULL and appear on no city page. That is a
-- separate change.

do $$
declare
  v_keep constant uuid := 'bb8eaca6-2691-4142-af24-c04d67bb2204';
  v_drop constant uuid := 'c2339f63-b5a1-4cd6-892e-6db446afa3c3';
begin
  perform set_config('app.actor', 'migration:99991797746854_zipolite_chizme_merge', true);

  if not exists (select 1 from public.venues where id = v_keep and duplicate_of_id is null) then
    raise notice 'chizme % absent or merged; nothing to do', v_keep;
    return;
  end if;

  if exists (select 1 from public.venues where id = v_drop and duplicate_of_id is null) then
    perform public.merge_venues(v_keep, v_drop);
  end if;

  update public.venues
     set description = 'Cocktail bar billed as a nude bar, on Callejón Privada Huisache near '
                    || 'Playa Zipolite. It serves martinis, margaritas and negronis from a wide '
                    || 'selection of spirits, and hosts live events.'
   where id = v_keep
     and (description is null or description = 'ChiZme is a bar in Zipolite, Oaxaca, Mexico.');

  update public.venues
     set postal_code = '70904'
   where id = v_keep and postal_code = '70804';

  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Daily 18:00-23:00',
           'regular', (select jsonb_agg(jsonb_build_object('day', d, 'open', '1800', 'close', '2300') order by d)
                         from generate_series(1, 7) d),
           'observed_at', '2026-12-19T12:42:00Z')
   where id = v_keep and hours is null;

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}')
                       || array['cocktails','full-bar','happy-hour','outdoor-seating']) order by 1)
   where id = v_keep
     and not (coalesce(amenities, '{}') @> array['cocktails','full-bar','happy-hour','outdoor-seating']);

  update public.venues
     set tags = array(select distinct unnest(coalesce(tags, '{}') || array['trans-friendly']) order by 1)
   where id = v_keep
     and not (coalesce(tags, '{}') @> array['trans-friendly']);

  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_keep, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('not-wheelchair-accessible', 'gender-neutral-restroom')),
         jsonb_build_array(
           jsonb_build_object('slug', 'not-wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: nein',
                              'source', 'Google Maps listing, screenshot 2026-12-19'),
           jsonb_build_object('slug', 'gender-neutral-restroom', 'quote', 'Unisex-Toilette: ja',
                              'source', 'Google Maps listing, screenshot 2026-12-19')),
         0.8, 'manual:google-maps-screenshot', 'open'
   where not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_keep
                        and q.field = 'accessibility_attributes' and q.status = 'open');
end
$$;

do $verify$
begin
  if not exists (select 1 from public.venues
                  where id = 'bb8eaca6-2691-4142-af24-c04d67bb2204' and duplicate_of_id is null) then
    return;
  end if;
  if exists (select 1 from public.venues
              where id = 'c2339f63-b5a1-4cd6-892e-6db446afa3c3' and duplicate_of_id is null) then
    raise exception 'chizme: duplicate still live';
  end if;
  if exists (select 1 from public.venues
              where id = 'bb8eaca6-2691-4142-af24-c04d67bb2204'
                and (hours is null or postal_code = '70804'
                     or description = 'ChiZme is a bar in Zipolite, Oaxaca, Mexico.')) then
    raise exception 'chizme: hours, postal code or description not filled';
  end if;
end
$verify$;
