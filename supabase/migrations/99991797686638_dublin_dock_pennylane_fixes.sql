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
end
$verify$;
