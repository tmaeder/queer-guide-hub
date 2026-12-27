-- Essen: gentleM, Man Moviethek and DIVINE Bar compared with their Google Maps
-- listings (screenshots sent 2026-12-27). All three already exist, no new rows.
-- Address and postcode agree on the two rows whose address the screenshots show;
-- their plus codes lie 7 m (gentleM) and 23 m (Man Moviethek) from our points.
--
-- gentleM (3b28f9c9): name in the bar's own spelling (was "Gentle M"), hours as
--   weekly slots instead of the Spartacus text, amenities, and the Instagram
--   link that stayed behind on a merged duplicate. Google shows only holiday
--   hours for Thursday and Friday (New Year), so those keep the 18-4 we had;
--   rausgegangen.de lists the same. Sunday closes at midnight, not 23:45.
--   Tag trans-friendly: the listing ticks "Sicherer Ort für Transgender", which
--   the site owner decided on 2026-12-27 always means that tag. Stored as a
--   reviewed assignment, otherwise entity_tags_before_write() only queues it.
-- Man Moviethek (c3486c27): Monday is closed; our text read as open. Category
--   shop -> bar: Google files it as a gay bar and our description calls it a
--   cruise bar. Not `cruising`, which would hide the page from signed-out
--   visitors. Amenities added. The phone stays, Google has none. The tag `sauna`
--   is removed: the site owner confirmed on 2026-12-27 that there is none. The
--   removal is also stored as a rejected suggestion, which
--   entity_tags_before_write() reads, so an importer cannot add it back.
-- DIVINE Bar (202c4ecd): amenities karaoke and drag-shows, and hours as text.
--   Google gives Wednesday and Saturday 15-1 and Sunday to Tuesday closed, but
--   only holiday hours for Thursday and Friday; queer-guide.de lists Wednesday
--   to Saturday from 15:00. No weekly slots, because leaving out Thursday and
--   Friday would show the bar as closed on both days.
--
-- Accessibility claims go to the review queue, never straight onto the row.
-- Not added: Rage Against Racism (Duisburg), an anti-racist metal festival
-- without a queer programme. Book & XXX was done in 99991798363263.
--
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_gentlem constant uuid := '3b28f9c9-beb9-4cee-819e-b8ba65ac8175';
  v_man     constant uuid := 'c3486c27-ba1f-4b52-addc-e6a13bca53c3';
  v_divine  constant uuid := '202c4ecd-a418-40e7-bf92-9c8947f96420';
  v_src     constant text := 'Google Maps listing, screenshot 2026-12-27';
  v_sauna   uuid;
  v_trans   uuid;
begin
  perform set_config('app.actor', 'migration:99991798376705_essen_gentlem_man_moviethek_divine', true);

  -- gentleM
  update public.venues set name = 'gentleM'
   where id = v_gentlem and duplicate_of_id is null and name = 'Gentle M';

  update public.venues set instagram = 'https://www.instagram.com/gentlem_bar/'
   where id = v_gentlem and duplicate_of_id is null and nullif(btrim(instagram), '') is null;

  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Mon-Wed 18:00-01:00, Thu-Sat 18:00-04:00, Sun 18:00-00:00',
           'regular', (select jsonb_agg(jsonb_build_object(
                           'day', d, 'open', '1800',
                           'close', case when d <= 3 then '+0100' when d <= 6 then '+0400' else '+0000' end)
                         order by d)
                         from generate_series(1, 7) d),
           'observed_at', '2026-12-27T09:43:00Z')
   where id = v_gentlem and duplicate_of_id is null
     and (hours is null or hours->>'source' = 'spartacus');

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array[
           'beer','cocktails','full-bar','food-service','happy-hour','live-music',
           'karaoke','dance-floor','wifi']) order by 1)
   where id = v_gentlem and duplicate_of_id is null
     and not (coalesce(amenities, '{}') @> array[
           'beer','cocktails','full-bar','food-service','happy-hour','live-music',
           'karaoke','dance-floor','wifi']);

  select id into v_trans from public.unified_tags
   where slug = 'trans-friendly' and status = 'active' and merged_into_id is null;
  if v_trans is not null
     and exists (select 1 from public.venues where id = v_gentlem and duplicate_of_id is null) then
    update public.tag_suggestions set status = 'approved', reviewed_at = now()
     where entity_id = v_gentlem and entity_type in ('venue', 'venues')
       and tag_id = v_trans and status in ('pending', 'rejected');

    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
    values (v_trans, v_gentlem, 'venues', 'manual',
            jsonb_build_object('source', v_src,
                               'excerpt', 'Publikum: Sicherer Ort für Transgender',
                               'origin', 'owner-rule'),
            now())
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = excluded.assignment_source,
          evidence = excluded.evidence,
          reviewed_at = excluded.reviewed_at
      where unified_tag_assignments.reviewed_at is null;

    update public.venues set tags = coalesce(tags, '{}') || array['trans-friendly']
     where id = v_gentlem and not ('trans-friendly' = any(coalesce(tags, '{}')));
  end if;

  -- Man Moviethek
  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Tue-Thu 12:00-01:00, Fri-Sat 12:00-04:00, Sun 14:00-01:00, Mon closed',
           'regular', (select jsonb_agg(jsonb_build_object(
                           'day', d,
                           'open', case when d = 7 then '1400' else '1200' end,
                           'close', case when d in (5, 6) then '+0400' else '+0100' end)
                         order by d)
                         from generate_series(2, 7) d),
           'observed_at', '2026-12-27T09:45:00Z')
   where id = v_man and duplicate_of_id is null
     and (hours is null or hours->>'source' = 'spartacus');

  update public.venues set category = 'bar'
   where id = v_man and duplicate_of_id is null and category = 'shop';

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array[
           'beer','full-bar','dance-floor']) order by 1)
   where id = v_man and duplicate_of_id is null
     and not (coalesce(amenities, '{}') @> array['beer','full-bar','dance-floor']);

  select id into v_sauna from public.unified_tags
   where slug = 'sauna' and status = 'active' and merged_into_id is null;
  if v_sauna is not null
     and exists (select 1 from public.venues where id = v_man and duplicate_of_id is null) then
    insert into public.tag_suggestions
      (entity_type, entity_id, tag_id, suggested_tag_name, source, status, confidence, reason, reviewed_at)
    values ('venue', v_man, v_sauna, 'sauna', 'entity-tag-rules-v1', 'rejected', 1,
            'Site owner, 2026-12-27: no sauna on the premises', now())
    on conflict (entity_id, entity_type, suggested_tag_name) do update
      set status = 'rejected', tag_id = excluded.tag_id, reason = excluded.reason, reviewed_at = excluded.reviewed_at
      where tag_suggestions.status <> 'rejected';
  end if;

  update public.venues set tags = array_remove(tags, 'sauna')
   where id = v_man and duplicate_of_id is null and 'sauna' = any(tags);

  -- DIVINE Bar
  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Wed 15:00-01:00, Thu-Fri from 15:00, Sat 15:00-01:00, Sun-Tue closed',
           'observed_at', '2026-12-27T11:59:00Z')
   where id = v_divine and duplicate_of_id is null and hours is null;

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array[
           'karaoke','drag-shows']) order by 1)
   where id = v_divine and duplicate_of_id is null
     and not (coalesce(amenities, '{}') @> array['karaoke','drag-shows']);

  -- Accessibility, for review. Skipped once any proposal exists, decided or not.
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', p.id, 'accessibility_attributes',
         jsonb_build_object('value', p.slugs), p.citations,
         0.8, 'manual:google-maps-screenshot', 'open'
    from (values
      (v_gentlem,
       jsonb_build_array('not-wheelchair-accessible', 'no-accessible-restroom'),
       jsonb_build_array(
         jsonb_build_object('slug', 'not-wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: nein', 'source', v_src),
         jsonb_build_object('slug', 'no-accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: nein', 'source', v_src))),
      (v_divine,
       jsonb_build_array('step-free-entrance'),
       jsonb_build_array(
         jsonb_build_object('slug', 'step-free-entrance', 'quote', 'Wheelchair symbol next to the category (Google uses it for the entrance)', 'source', v_src)))
    ) as p(id, slugs, citations)
   where exists (select 1 from public.venues v where v.id = p.id and v.duplicate_of_id is null)
     and not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = p.id
                        and q.field = 'accessibility_attributes');
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id in ('3b28f9c9-beb9-4cee-819e-b8ba65ac8175', 'c3486c27-ba1f-4b52-addc-e6a13bca53c3')
                and duplicate_of_id is null
                and (hours is null or hours->>'source' = 'spartacus')) then
    raise exception 'essen venues: stale hours still set';
  end if;
  if exists (select 1 from public.venues
              where id = 'c3486c27-ba1f-4b52-addc-e6a13bca53c3' and duplicate_of_id is null
                and 'sauna' = any(tags)) then
    raise exception 'man moviethek: sauna tag still set';
  end if;
end
$verify$;
