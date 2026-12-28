-- Schwarzes Café, Berlin (4b3b1101) compared with its Google Maps listing
-- (screenshots sent 2026-12-28). Same venue: street and postcode agree and the
-- listing's plus code G84F+6M lies 8 m from our point.
--
-- Our row had contact data only. Added: tags trans-friendly (the listing ticks
--   "Sicherer Ort für Transgender", which the site owner decided always means
--   that tag) and queer-friendly ("LGBTQ+-freundlich", mapped as in
--   _shared/amenity-normalize.ts), hours and amenities. The address is put in
--   the usual order. Tags are reviewed assignments, otherwise
--   entity_tags_before_write() only queues them.
-- Hours: the weekly table on Google shows the holiday times, valid until
--   10 January. Stored are the regular ones from the same listing's description.
--   That text leaves out Sunday; both Sundays in the screenshots open at 08:00
--   but their closing times are holiday ones. No weekly slots, because leaving
--   out Sunday would show the café as closed.
--
-- Accessibility claims go to the review queue, never straight onto the row.
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_venue constant uuid := '4b3b1101-b523-4541-a487-0f8764533ba1';
  v_src   constant text := 'Google Maps listing, screenshot 2026-12-28';
  v_add   constant text[] := array['beer','breakfast','cocktails','coffee','family-friendly',
                                   'food-service','outdoor-seating','pets-allowed','tv-screens'];
  r record;
begin
  perform set_config('app.actor', 'migration:99991798489195_berlin_schwarzes_cafe_google_comparison', true);

  if not exists (select 1 from public.venues where id = v_venue and duplicate_of_id is null) then
    raise notice 'schwarzes-cafe: no live row, nothing to do';
    return;
  end if;

  update public.venues set address = 'Kantstraße 148'
   where id = v_venue and address = '148, Kantstraße, Berlin, 10623';

  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Mon 08:00-02:00, Tue 10:00-02:00, Wed-Thu 08:00-02:00, Fri-Sat 08:00-03:00, Sun from 08:00',
           'observed_at', '2026-12-28T14:39:00Z')
   where id = v_venue and hours is null;

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || v_add) order by 1)
   where id = v_venue and not (coalesce(amenities, '{}') @> v_add);

  for r in
    select t.id, t.slug, x.excerpt, x.origin
      from (values
        ('trans-friendly', 'Publikum: Sicherer Ort für Transgender', 'owner-rule'),
        ('queer-friendly', 'Publikum: LGBTQ+-freundlich', 'listing-attribute')
      ) as x(slug, excerpt, origin)
      join public.unified_tags t
        on t.slug = x.slug and t.status = 'active' and t.merged_into_id is null
  loop
    update public.tag_suggestions set status = 'approved', reviewed_at = now()
     where entity_id = v_venue and entity_type in ('venue', 'venues')
       and tag_id = r.id and status in ('pending', 'rejected');

    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
    values (r.id, v_venue, 'venues', 'manual',
            jsonb_build_object('source', v_src, 'excerpt', r.excerpt, 'origin', r.origin),
            now())
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = excluded.assignment_source,
          evidence = excluded.evidence,
          reviewed_at = excluded.reviewed_at
      where unified_tag_assignments.reviewed_at is null;

    update public.venues set tags = coalesce(tags, '{}') || array[r.slug]
     where id = v_venue and not (r.slug = any(coalesce(tags, '{}')));
  end loop;

  -- Skipped once any proposal exists, decided or not.
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_venue, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('step-free-entrance', 'accessible-restroom')),
         jsonb_build_array(
           jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Rollstuhlgerechter Eingang: ja', 'source', v_src),
           jsonb_build_object('slug', 'accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: ja', 'source', v_src)),
         0.8, 'manual:google-maps-screenshot', 'open'
   where not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_venue
                        and q.field = 'accessibility_attributes');
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.unified_tags
              where slug = 'trans-friendly' and status = 'active' and merged_into_id is null)
     and exists (select 1 from public.venues
                  where id = '4b3b1101-b523-4541-a487-0f8764533ba1' and duplicate_of_id is null
                    and not ('trans-friendly' = any(coalesce(tags, '{}')))) then
    raise exception 'schwarzes-cafe: trans-friendly missing from tags';
  end if;
end
$verify$;
