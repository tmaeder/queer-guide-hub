-- Motzstraße, Berlin: four places compared with their Google Maps listings
-- (screenshots sent 2026-12-29). Approved by the site owner on 2026-12-31.
--
-- Romeo und Romeo (d2e0540e): address, phone, website and hours agree; the
--   listing's plus code F8XX+8Q lies 16 m from our point. Added: the tag
--   trans-friendly (the listing ticks "Sicherer Ort für Transgender", which the
--   owner decided always means that tag) and amenities. Category stays cafe.
--   Not added: the roof terrace, implausible for a ground-floor café.
-- Buchladen Eisenherz (c4739f33) and Butcherei Lindinger (db0354b9): approved
--   rows that only the directory check (99991798623981) kept hidden. Both get an
--   owner decision, locked so that no automatic check reverses it. Butcherei's
--   address held the directory heading "Leather & Fetish Shops"; Motzstraße 18
--   comes from our own events there and from other directories, not from the
--   screenshots.
-- MLoY concept store – BARCODE BERLIN (new): no row readable by the public role;
--   the insert checks again against every row and reuses a hidden one.
--   Coordinates decoded from the plus code F8XX+3M. Google shows only holiday
--   hours for Thursday and Friday, so there are no weekly slots: leaving out
--   those days would show the shop as closed.
--
-- LatexAS is not added: the screenshots show no address.
-- Accessibility claims go to the review queue, never straight onto the row.
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_romeo     constant uuid := 'd2e0540e-6ee6-4ca0-a898-c098b74fc61c';
  v_eisenherz constant uuid := 'c4739f33-fb12-4283-94f4-da98d6175d11';
  v_butcherei constant uuid := 'db0354b9-26ad-44ea-bab9-2ee7ac598665';
  v_berlin    constant uuid := '5761c6c4-3ed6-4429-832b-025e508db544';
  v_src       constant text := 'Google Maps listing, screenshot 2026-12-29';
  v_add       constant text[] := array['beer','cocktails','food-service','full-bar',
                                       'outdoor-seating','parking','pets-allowed'];
  v_mloy      uuid;
  r           record;
begin
  perform set_config('app.actor', 'migration:99991798739212_berlin_motzstrasse_google_comparison', true);

  -- Romeo und Romeo
  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || v_add) order by 1)
   where id = v_romeo and duplicate_of_id is null
     and not (coalesce(amenities, '{}') @> v_add);

  -- Butcherei Lindinger. The content identity guard refuses the corrected
  -- address while a second row for the place is live; the rest still applies.
  begin
    update public.venues set address = 'Motzstraße 18'
     where id = v_butcherei and duplicate_of_id is null and address = 'Leather & Fetish Shops';
  exception when unique_violation then
    raise warning 'butcherei: address kept, a second row for this venue exists (%)', sqlerrm;
  end;

  -- MLoY
  select id into v_mloy from public.venues
   where duplicate_of_id is null
     and (slug = 'mloy-concept-store-barcode-berlin' or phone = '+493065013704'
          or (city_id = v_berlin and name ~* '\mmloy\M'))
   order by created_at limit 1;

  if v_mloy is null and exists (select 1 from public.cities where id = v_berlin and duplicate_of_id is null) then
    begin
      insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                                 latitude, longitude, phone, website, description, tags, hours, data_source)
      select 'MLoY concept store – BARCODE BERLIN', 'mloy-concept-store-barcode-berlin', 'shop',
             'Eisenacher Straße 10', '10777', 'Berlin', c.id, 'DE', c.country_id,
             52.497688, 13.349188, '+493065013704', 'https://www.barcodeberlin.com/',
             'Queer concept store of the label BARCODE Berlin, with fashion, clubwear and sportswear. '
          || 'MLoY stands for "My Lips on Yours".',
             array['shop', 'fashion'],
             jsonb_build_object(
               'source', 'google_maps',
               'display', 'Mon-Wed 12:00-20:00, Sat 12:00-20:00, Sun closed. Thu-Fri: check with the shop',
               'observed_at', '2026-12-29T14:15:00Z'),
             'manual'
        from public.cities c where c.id = v_berlin
      returning id into v_mloy;
    exception when unique_violation then
      raise warning 'mloy: not added, matching content exists (%)', sqlerrm;
    end;
  end if;

  -- Tags. Stored as reviewed assignments, otherwise entity_tags_before_write()
  -- only queues them.
  for r in
    select x.venue, t.id as tag, t.slug, x.excerpt, x.origin
      from (values
        (v_romeo, 'trans-friendly', 'Publikum: Sicherer Ort für Transgender', 'owner-rule'),
        (v_mloy,  'trans-friendly', 'Publikum: Sicherer Ort für Transgender', 'owner-rule'),
        (v_mloy,  'queer-friendly', 'Publikum: LGBTQ+-freundlich', 'listing-attribute')
      ) as x(venue, slug, excerpt, origin)
      join public.unified_tags t
        on t.slug = x.slug and t.status = 'active' and t.merged_into_id is null
      join public.venues v on v.id = x.venue and v.duplicate_of_id is null
  loop
    update public.tag_suggestions set status = 'approved', reviewed_at = now()
     where entity_id = r.venue and entity_type in ('venue', 'venues')
       and tag_id = r.tag and status in ('pending', 'rejected');

    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
    values (r.tag, r.venue, 'venues', 'manual',
            jsonb_build_object('source', v_src, 'excerpt', r.excerpt, 'origin', r.origin),
            now())
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = excluded.assignment_source,
          evidence = excluded.evidence,
          reviewed_at = excluded.reviewed_at
      where unified_tag_assignments.reviewed_at is null;

    update public.venues set tags = coalesce(tags, '{}') || array[r.slug]
     where id = r.venue and not (r.slug = any(coalesce(tags, '{}')));
  end loop;

  -- Directory decision: visible, by the owner. A locked decision stands.
  insert into api_private.directory_decisions (kind, entity_id, verdict, evidence, locked)
  select 'venue', v.id, 'supported',
         jsonb_build_object('basis', 'owner_decision', 'reason', 'Confirmed by the site owner, 2026-12-31',
                            'source', v_src),
         true
    from public.venues v
   where v.id in (v_eisenherz, v_butcherei, v_mloy) and v.duplicate_of_id is null
  on conflict (kind, entity_id) do update
    set verdict = excluded.verdict, evidence = excluded.evidence, locked = true, checked_at = now(),
        revision = api_private.directory_decisions.revision + 1
    where not api_private.directory_decisions.locked;

  update public.review_queue set status = 'resolved', resolved_at = now()
   where review_type = 'directory_evidence' and entity_type = 'venue' and status = 'pending'
     and entity_id in (v_eisenherz, v_butcherei, v_mloy);

  -- Accessibility, for review. Skipped once any proposal exists, decided or not.
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', p.id, 'accessibility_attributes',
         jsonb_build_object('value', p.slugs), p.citations,
         0.8, 'manual:google-maps-screenshot', 'open'
    from (values
      (v_romeo,
       jsonb_build_array('step-free-entrance', 'accessible-restroom', 'accessible-seating'),
       jsonb_build_array(
         jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_src),
         jsonb_build_object('slug', 'accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: ja', 'source', v_src),
         jsonb_build_object('slug', 'accessible-seating', 'quote', 'Rollstuhlgerechte Sitzgelegenheiten: ja', 'source', v_src))),
      (v_mloy,
       jsonb_build_array('step-free-entrance'),
       jsonb_build_array(
         jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_src)))
    ) as p(id, slugs, citations)
   where exists (select 1 from public.venues v where v.id = p.id and v.duplicate_of_id is null)
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = p.id
                        and q.field = 'accessibility_attributes');
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.unified_tags
              where slug = 'trans-friendly' and status = 'active' and merged_into_id is null)
     and exists (select 1 from public.venues
                  where id = 'd2e0540e-6ee6-4ca0-a898-c098b74fc61c' and duplicate_of_id is null
                    and not ('trans-friendly' = any(coalesce(tags, '{}')))) then
    raise exception 'romeo-und-romeo: trans-friendly missing from tags';
  end if;
  if exists (select 1 from public.venues v
              where v.duplicate_of_id is null
                and v.id in ('c4739f33-fb12-4283-94f4-da98d6175d11', 'db0354b9-26ad-44ea-bab9-2ee7ac598665')
                and not exists (select 1 from api_private.directory_decisions d
                                 where d.kind = 'venue' and d.entity_id = v.id
                                   and (d.verdict = 'supported' or d.locked))) then
    raise exception 'motzstrasse: a released venue has no directory decision';
  end if;
end
$verify$;
