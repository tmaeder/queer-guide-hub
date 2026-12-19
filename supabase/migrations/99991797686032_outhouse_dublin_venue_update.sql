-- Outhouse LGBTQ+ Centre, Dublin: fill the venue from its Google Maps listing.
--
-- Source: three screenshots of the Google Maps listing sent by the site owner
-- on 2026-12-19 (overview, opening hours, "Info" tab). The venue already
-- exists (c65af6b3-…, its duplicate 7148a4b0-… is merged into it), so this
-- only fills empty fields and corrects two wrong values. No new venue.
--
-- What changes, and on what evidence:
--   description   the stored text was the generated stub "… is a venue in
--                 Dublin, IE." Replaced only if it is still that stub.
--   hours         was NULL. The listing shows Tue-Fri 11-21, Sat 11-18,
--                 Sun + Mon closed. `regular` (1 = Monday) is what
--                 isOpenNow() reads; `display` is what the page prints.
--   postal_code   the column said D01 CX97 while the stored address and the
--                 listing both say D01 R290.
--   address       ends in the German "Irland"; English "Ireland".
--   amenities     + coffee (the listing names a café with coffee and snacks).
--   tags          + trans-friendly (the listing marks it a safe place for
--                 trans people).
--
-- Accessibility is NOT written to the venue. Accessibility claims are always
-- review-gated on this platform, so they are queued in entity_review_queue
-- for a human: hearing-loop, gender-neutral-restroom (yes on the listing) and
-- not-wheelchair-accessible, no-accessible-restroom (no on the listing). The
-- listing's "no wheelchair seating" and "no wheelchair parking" have no
-- negative slug in the vocabulary and are left out rather than mapped.
--
-- Every UPDATE is guarded on the current value, so a later human edit wins
-- and a re-run changes nothing.

do $$
declare
  v_id constant uuid := 'c65af6b3-7301-4ee0-a308-20abacde5fa1';
begin
  perform set_config('app.actor', 'migration:99991797686032_outhouse_dublin_venue_update', true);

  if not exists (select 1 from public.venues where id = v_id and duplicate_of_id is null) then
    raise notice 'outhouse venue % absent or merged; nothing to do', v_id;
    return;
  end if;

  update public.venues
     set description = 'LGBTQ+ community and cultural centre on Capel Street in Dublin 1. '
                    || 'It has a café serving coffee and snacks and a library, and hosts '
                    || 'regular events and community groups.'
   where id = v_id
     and (description is null or description = 'Outhouse LGBTQ+ Centre is a venue in Dublin, IE.');

  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Tue-Fri 11:00-21:00, Sat 11:00-18:00, Sun-Mon closed',
           'regular', jsonb_build_array(
             jsonb_build_object('day', 2, 'open', '1100', 'close', '2100'),
             jsonb_build_object('day', 3, 'open', '1100', 'close', '2100'),
             jsonb_build_object('day', 4, 'open', '1100', 'close', '2100'),
             jsonb_build_object('day', 5, 'open', '1100', 'close', '2100'),
             jsonb_build_object('day', 6, 'open', '1100', 'close', '1800')
           ),
           'observed_at', '2026-12-19T12:11:00Z')
   where id = v_id
     and hours is null;

  update public.venues
     set postal_code = 'D01 R290'
   where id = v_id
     and postal_code = 'D01 CX97';

  update public.venues
     set address = regexp_replace(address, ',\s*Irland\s*$', ', Ireland')
   where id = v_id
     and address ~ ',\s*Irland\s*$';

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array['coffee']) order by 1)
   where id = v_id
     and not (coalesce(amenities, '{}') @> array['coffee']);

  update public.venues
     set tags = array(select distinct unnest(coalesce(tags, '{}') || array['trans-friendly']) order by 1)
   where id = v_id
     and not (coalesce(tags, '{}') @> array['trans-friendly']);

  -- Accessibility goes to review, never to the venue directly. Skip if an
  -- open accessibility proposal already exists (uq_erq_open would refuse it).
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_id, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array(
           'hearing-loop', 'gender-neutral-restroom',
           'not-wheelchair-accessible', 'no-accessible-restroom')),
         jsonb_build_array(
           jsonb_build_object('slug', 'hearing-loop', 'quote', 'Induktive Höranlage: ja',
                              'source', 'Google Maps listing, screenshot 2026-12-19'),
           jsonb_build_object('slug', 'gender-neutral-restroom', 'quote', 'Unisex-Toilette: ja',
                              'source', 'Google Maps listing, screenshot 2026-12-19'),
           jsonb_build_object('slug', 'not-wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: nein',
                              'source', 'Google Maps listing, screenshot 2026-12-19'),
           jsonb_build_object('slug', 'no-accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: nein',
                              'source', 'Google Maps listing, screenshot 2026-12-19')),
         0.8, 'manual:google-maps-screenshot', 'open'
   where not exists (
     select 1 from public.entity_review_queue q
      where q.entity_type = 'venue' and q.entity_id = v_id
        and q.field = 'accessibility_attributes' and q.status = 'open');
end
$$;

-- Postconditions: assert the state this file exists to reach.
do $verify$
declare
  v_id constant uuid := 'c65af6b3-7301-4ee0-a308-20abacde5fa1';
  v record;
begin
  select * into v from public.venues where id = v_id and duplicate_of_id is null;
  if not found then
    return;
  end if;

  if v.description = 'Outhouse LGBTQ+ Centre is a venue in Dublin, IE.' then
    raise exception 'outhouse: description still the generated stub';
  end if;
  if v.hours is null then
    raise exception 'outhouse: hours still empty';
  end if;
  if v.postal_code = 'D01 CX97' then
    raise exception 'outhouse: postal code still D01 CX97';
  end if;
  if not exists (select 1 from public.entity_review_queue q
                  where q.entity_type = 'venue' and q.entity_id = v_id
                    and q.field = 'accessibility_attributes') then
    raise exception 'outhouse: accessibility proposal not queued';
  end if;
end
$verify$;
