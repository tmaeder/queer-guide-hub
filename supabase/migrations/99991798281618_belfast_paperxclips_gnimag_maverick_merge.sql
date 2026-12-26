-- Belfast: Paperxclips Books and GNI Mag added, Union Street Bar enriched,
-- the two rows for The Maverick merged.
--
-- Source: Google Maps screenshots sent by Ralf on 2026-12-25, checked against
-- the businesses' own sites the same day. Checked absent before writing, on the
-- signed-out site (search and the Belfast venue list); the inserts below check
-- again against every row, including the ones hidden from signed-out readers.
--
-- Paperxclips Books (new venue, 'shop'): address, hours and email from
--   paperxclips.com. Google still calls it a barbershop too; the shop's own
--   site says it no longer offers haircuts, so that is left out. Opened July
--   2022 (discovernorthernireland.com). Coordinates decoded from the listing's
--   plus code J338+2F.
--
-- GNI Mag (new organization, 'publisher'): it is a magazine, not a place.
--   gnimag.com/contact gives 15 Union Street; older imprints say number 13.
--   Google's mobile number is not on the magazine's site and the site's only
--   general address is a named person's, so neither is stored.
--
-- Union Street Bar (cdb0838e): placeholder description replaced, opening month
--   and amenities filled. No hours: the screenshots show one evening only.
--
-- The Maverick <- Maverick Belfast: same bar, 1 Union Street. The keep carries
--   the website and the phone number current listings use (+44 28 9094 2049).
--   Reversible with unmerge_venues (schema:1 audit row).
--
-- Accessibility claims go to the review queue, never straight onto the row.
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_city    uuid;
  v_country uuid;
  v_union   constant uuid := 'cdb0838e-093d-4703-ab91-966b335396cd';
  v_paper   uuid;
  v_org     uuid;
  v_keep    public.venues%rowtype;
  v_drop    public.venues%rowtype;
  v_gmaps   constant text := 'Google Maps listing, screenshot 2026-12-25';
  v_site    constant text := 'https://paperxclips.com/accessibility';
  v_amen    constant text[] := array['beer','cocktails','happy-hour','food-service','live-music',
                                     'karaoke','drag-shows','dance-floor','outdoor-seating','wifi','pets-allowed'];
begin
  perform set_config('app.actor', 'migration:99991798281618_belfast_paperxclips_gnimag_maverick_merge', true);

  select id, country_id into v_city, v_country
    from public.cities where slug = 'belfast-gb-kk9r7' and duplicate_of_id is null;
  if v_city is null then
    raise notice 'belfast: city row absent, nothing to do';
    return;
  end if;

  -- 1. Paperxclips Books
  select id into v_paper from public.venues
   where duplicate_of_id is null
     and (slug = 'paperxclips-books'
          or website ~* '^(https?://)?(www\.)?paperxclips\.com'
          or (city_id = v_city and name ilike 'paper%clips%'))
   limit 1;
  if v_paper is null then
    insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                               latitude, longitude, website, email, description, tags,
                               opened_on, opened_on_precision, hours, data_source)
    values ('Paperxclips Books', 'paperxclips-books', 'shop', '162 North St', 'BT1 1QS',
            'Belfast', v_city, 'GB', v_country,
            54.602563, -5.933813, 'https://paperxclips.com/', 'info@paperxclips.com',
            'Trans-owned queer bookshop, coffee shop and community space on North Street in Belfast.',
            array['queer-friendly', 'lgbtq-bookstore', 'cafe'],
            date '2022-07-01', 'month',
            jsonb_build_object(
              'source', 'website',
              'display', 'Wed-Sun 11:00-20:00, Mon-Tue closed',
              'regular', (select jsonb_agg(jsonb_build_object('day', d, 'open', '1100', 'close', '2000') order by d)
                            from generate_series(3, 7) d),
              'observed_at', '2026-12-25T21:30:00Z'),
            'manual')
    returning id into v_paper;

    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
    values ('venue', v_paper, 'accessibility_attributes',
            jsonb_build_object('value', jsonb_build_array(
              'step-free-entrance', 'accessible-restroom', 'gender-neutral-restroom')),
            jsonb_build_array(
              jsonb_build_object('slug', 'step-free-entrance', 'quote', 'step-free access', 'source', v_site),
              jsonb_build_object('slug', 'accessible-restroom', 'quote', 'wheelchair-accessible bathroom', 'source', v_site),
              jsonb_build_object('slug', 'gender-neutral-restroom', 'quote', 'gender-neutral bathroom', 'source', v_site)),
            0.9, 'manual:website', 'open');
  end if;

  -- 2. GNI Mag
  if not exists (select 1 from public.organizations o
                  where o.duplicate_of_id is null
                    and (lower(o.name) in ('gni mag', 'gnimag', 'gni magazine')
                         or o.website_domain = public.org_normalize_domain('https://gnimag.com/'))) then
    v_org := public.org_mint('GNI Mag', 'https://gnimag.com/', v_city, v_country, null, 'publisher',
               jsonb_build_object('source', 'manual', 'by', 'migration:99991798281618_belfast_paperxclips_gnimag_maverick_merge'));
    update public.organizations
       set description = coalesce(description, 'LGBTQ+ lifestyle magazine for Northern Ireland, published in Belfast.'),
           address     = coalesce(address, '15 Union St'),
           postal_code = coalesce(postal_code, 'BT1 2JF'),
           latitude    = coalesce(latitude, 54.603938),
           longitude   = coalesce(longitude, -5.931813)
     where id = v_org;
  end if;

  -- 3. Union Street Bar
  update public.venues
     set description = 'Gay bar and restaurant in a former Victorian shoe factory on Union Street, open since '
                    || 'December 2003. Drag, karaoke, bingo and quiz nights, plus a rooftop outdoor area.'
   where id = v_union and duplicate_of_id is null
     and (description is null or description = 'Union Street Bar is a bar in Belfast, United Kingdom.');
  update public.venues
     set opened_on = date '2003-12-01', opened_on_precision = 'month'
   where id = v_union and duplicate_of_id is null and opened_on is null;
  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || v_amen) order by 1)
   where id = v_union and duplicate_of_id is null and not (coalesce(amenities, '{}') @> v_amen);
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_union, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array(
           'wheelchair-accessible', 'accessible-restroom', 'accessible-seating')),
         jsonb_build_array(
           jsonb_build_object('slug', 'wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_gmaps),
           jsonb_build_object('slug', 'accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: ja', 'source', v_gmaps),
           jsonb_build_object('slug', 'accessible-seating', 'quote', 'Rollstuhlgerechte Sitzgelegenheiten: ja', 'source', v_gmaps)),
         0.8, 'manual:google-maps-screenshot', 'open'
   where exists (select 1 from public.venues where id = v_union and duplicate_of_id is null)
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_union
                        and q.field = 'accessibility_attributes' and q.status = 'open');

  -- 4. The Maverick <- Maverick Belfast. Slugs are unique; the street address is
  --    the check that these are the two rows that were read.
  select * into v_keep from public.venues where slug = 'the-maverick';
  select * into v_drop from public.venues where slug = 'maverick-belfast';
  if v_keep.id is null or v_drop.id is null then
    raise notice 'belfast: a Maverick row is absent (partial database), merge skipped';
  elsif v_keep.duplicate_of_id is not null or v_drop.duplicate_of_id is not null
     or v_keep.closed_at is not null or v_drop.closed_at is not null
     or coalesce(v_keep.address, '') !~* '^1 Union St' or coalesce(v_drop.address, '') !~* '^1 Union St' then
    raise notice 'belfast: Maverick pair is not the one that was read, merge skipped';
  else
    perform public._venue_merge_core(v_keep.id, v_drop.id, null);
  end if;
end
$mig$;

do $verify$
declare
  v_city uuid;
begin
  select id into v_city from public.cities where slug = 'belfast-gb-kk9r7' and duplicate_of_id is null;
  if v_city is null then return; end if;

  if not exists (select 1 from public.venues
                  where duplicate_of_id is null
                    and (slug = 'paperxclips-books'
                         or website ~* '^(https?://)?(www\.)?paperxclips\.com'
                         or (city_id = v_city and name ilike 'paper%clips%'))) then
    raise exception 'belfast: Paperxclips missing after insert';
  end if;

  if not exists (select 1 from public.organizations
                  where duplicate_of_id is null
                    and (lower(name) in ('gni mag', 'gnimag', 'gni magazine')
                         or website_domain = public.org_normalize_domain('https://gnimag.com/'))) then
    raise exception 'belfast: GNI Mag missing after insert';
  end if;

  if (select count(*) from public.venues
       where slug in ('the-maverick', 'maverick-belfast')
         and duplicate_of_id is null and closed_at is null
         and address ~* '^1 Union St') > 1 then
    raise exception 'belfast: both Maverick rows still live';
  end if;
end
$verify$;
