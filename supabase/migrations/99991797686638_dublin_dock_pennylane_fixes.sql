-- Two Dublin venue defects found while checking Capel Street (2026-12-19).
--
-- 1. The Dock (7f3b759e-…), sauna, Dublin.
--    Its address "603 West Pete Rose Way" and phone +1 513 241 5623 belong to
--    The Dock, a club in Cincinnati, Ohio (Pete Rose Way runs along the
--    Cincinnati riverfront; 513 is a Cincinnati area code). Everything else on
--    the row is Dublin: the coordinates (53.3459, -6.2702, on the quays),
--    the Spartacus description ("part of 'Inn on the Liffey' guest house"),
--    EUR prices in the hours. A name-only match copied the namesake's contact
--    data onto the Dublin row.
--    Remedy: clear the two wrong values, keep everything else, raise
--    needs_attention. The correct street address is NOT written: it is not
--    in any source this change can read, and a guessed address is worse than
--    an empty one. The cleared values are kept in enrichment_status.
--
-- 2. Pennylane (55dce543-…) and The Pennylane (8e79c464-…), bar, Dublin.
--    Same phone (+353 1 561 2375), same building (2 Great Strand Street /
--    Regent House), 2 m apart. One bar, two rows. Keep 55dce543 (older, has
--    structured opening hours, higher quality score); merge 8e79c464 into it
--    via merge_venues, which is reversible with unmerge_venues(audit_id).
--    The dropped row's description is copied first, only if the kept row
--    has none.
--
-- 3. Pennylane, from its Google Maps listing (screenshots sent 2026-12-19).
--    Opening hours already match the listing and are left alone. Coordinates
--    match its plus code 8PWM+H2. Changed:
--      postal_code  D01 XD72 -> D01 P9K1 (the listing's address)
--      amenities    + outdoor-seating, beer, cocktails, full-bar, food-service
--                   (listing: outdoor seating; beer, cocktails, spirits, wine,
--                   food)
--    "Wheelchair-accessible entrance: yes" is queued for review as
--    wheelchair-accessible (the slug amenity-truth-backfill maps that Google
--    attribute to), never written to the venue directly.
--
-- 4. The Boilerhouse, sauna, 12 Crane Lane, from its Google Maps listing
--    (screenshots sent 2026-12-19). Two live rows for one venue:
--    b40fd0ab-… (the-boilerhouse-1, already the merge target of two older
--    rows) and 007d1711-… (the-boilerhouse-sauna, lavenderatlas). Same phone,
--    same address, a few metres apart. 007d1711 is merged into b40fd0ab.
--    Changed on the kept row:
--      description  the generated stub becomes a description built from the
--                   listing (gay, bi and curious men; dark room, sling areas,
--                   private rooms, coffee bar without alcohol)
--      postal_code  D01 P5P5 -> D02 DR72 (the listing; D01 is north of the
--                   river, Crane Lane is in Temple Bar, Dublin 2)
--      address      "12 Crane Lane" -> "12 Crane Lane, Temple Bar"
--      amenities    + darkroom, private-cabins, lockers, coffee
--    "Wheelchair-accessible entrance: no" is queued for review as
--    not-wheelchair-accessible.
--    Opening hours are NOT changed: the listing showed Thursday and Friday
--    only as Christmas closures, so the regular week is not fully known, and
--    a partial table would show those days as closed.
--
-- "Regent House" (ccdbd9ed-…, category other, deindexed) is the building the
-- bar is in, not a venue. Left alone here; its disposition is a separate call.

do $$
declare
  v_dock constant uuid := '7f3b759e-4135-4383-9a10-445c1ba15eff';
  v_keep constant uuid := '55dce543-7f80-40c0-990e-4b9ca8321e62';
  v_drop constant uuid := '8e79c464-6e15-44a6-9b37-03650fc411c9';
begin
  perform set_config('app.actor', 'migration:99991797686638_dublin_dock_pennylane_fixes', true);

  -- 1. The Dock: guarded on the exact wrong values, so a later human fix wins.
  update public.venues
     set enrichment_status = coalesce(enrichment_status, '{}'::jsonb)
           || jsonb_build_object('namesake_contact_cleared', jsonb_build_object(
                'by', 'migration:99991797686638',
                'reason', 'address and phone belonged to The Dock, Cincinnati, OH',
                'address', address,
                'phone', phone)),
         address = case when address = '603 West Pete Rose Way' then '' else address end,
         phone   = case when phone = '+15132415623' then null else phone end,
         needs_attention = true
   where id = v_dock
     and (address = '603 West Pete Rose Way' or phone = '+15132415623');

  -- 2. Pennylane: copy the description, then merge.
  if exists (select 1 from public.venues where id = v_keep and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = v_drop and duplicate_of_id is null) then
    update public.venues k
       set description = d.description
      from public.venues d
     where k.id = v_keep and d.id = v_drop
       and k.description is null and d.description is not null;

    perform public.merge_venues(v_keep, v_drop);
  end if;

  -- 3. Pennylane details.
  update public.venues
     set postal_code = 'D01 P9K1'
   where id = v_keep and postal_code = 'D01 XD72';

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}')
                       || array['outdoor-seating','beer','cocktails','full-bar','food-service']) order by 1)
   where id = v_keep
     and not (coalesce(amenities, '{}') @> array['outdoor-seating','beer','cocktails','full-bar','food-service']);

  -- 4. The Boilerhouse.
  if exists (select 1 from public.venues where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116' and duplicate_of_id is null)
     and exists (select 1 from public.venues where id = '007d1711-b7b6-4497-9a4f-bddb9eab76cb' and duplicate_of_id is null) then
    perform public.merge_venues('b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116', '007d1711-b7b6-4497-9a4f-bddb9eab76cb');
  end if;

  update public.venues
     set description = 'Sauna for gay, bi and curious men on Crane Lane in Temple Bar. '
                    || 'It has a dark room and sling areas, private rooms free to use, '
                    || 'and a coffee bar serving coffee, soft drinks and alcohol-free beer.'
   where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
     and (description is null or description = 'The Boilerhouse is a venue in Dublin, IE.');

  update public.venues
     set postal_code = 'D02 DR72'
   where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116' and postal_code = 'D01 P5P5';

  update public.venues
     set address = '12 Crane Lane, Temple Bar'
   where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116' and address = '12 Crane Lane';

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}')
                       || array['darkroom','private-cabins','lockers','coffee']) order by 1)
   where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
     and not (coalesce(amenities, '{}') @> array['darkroom','private-cabins','lockers','coffee']);

  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'::uuid, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('not-wheelchair-accessible')),
         jsonb_build_array(jsonb_build_object('slug', 'not-wheelchair-accessible',
           'quote', 'Rollstuhlgerechter Eingang: nein',
           'source', 'Google Maps listing, screenshot 2026-12-19')),
         0.8, 'manual:google-maps-screenshot', 'open'
   where exists (select 1 from public.venues where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116')
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
                        and q.field = 'accessibility_attributes' and q.status = 'open');

  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_keep, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('wheelchair-accessible')),
         jsonb_build_array(jsonb_build_object('slug', 'wheelchair-accessible',
           'quote', 'Rollstuhlgerechter Eingang: ja',
           'source', 'Google Maps listing, screenshot 2026-12-19')),
         0.8, 'manual:google-maps-screenshot', 'open'
   where exists (select 1 from public.venues where id = v_keep)
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_keep
                        and q.field = 'accessibility_attributes' and q.status = 'open');
end
$$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id = '7f3b759e-4135-4383-9a10-445c1ba15eff'
                and (address ilike '%Pete Rose%' or phone = '+15132415623')) then
    raise exception 'the dock: Cincinnati contact data still on the Dublin row';
  end if;

  if exists (select 1 from public.venues where id = '55dce543-7f80-40c0-990e-4b9ca8321e62')
     and exists (select 1 from public.venues
                  where id = '8e79c464-6e15-44a6-9b37-03650fc411c9'
                    and duplicate_of_id is null) then
    raise exception 'pennylane: duplicate still live';
  end if;

  if exists (select 1 from public.venues
              where id = '55dce543-7f80-40c0-990e-4b9ca8321e62' and postal_code = 'D01 XD72') then
    raise exception 'pennylane: postal code still D01 XD72';
  end if;

  if exists (select 1 from public.venues where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116')
     and exists (select 1 from public.venues
                  where id = '007d1711-b7b6-4497-9a4f-bddb9eab76cb' and duplicate_of_id is null) then
    raise exception 'boilerhouse: duplicate still live';
  end if;
  if exists (select 1 from public.venues
              where id = 'b40fd0ab-b89e-4d9b-bb66-00e4e4e3c116'
                and (postal_code = 'D01 P5P5' or description = 'The Boilerhouse is a venue in Dublin, IE.')) then
    raise exception 'boilerhouse: stub description or wrong postal code survived';
  end if;
end
$verify$;
