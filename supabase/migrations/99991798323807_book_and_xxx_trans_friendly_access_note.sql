-- Book & XXX, Düsseldorf (venue a7e780c7): tag trans-friendly and an access note.
--
-- Source: Google Maps screenshots sent 2026-12-26. Address, plus code, phone and
-- Monday-Wednesday hours agree with our row, so the listing is the same shop. It
-- states "Sicherer Ort für Transgender: ja" and "Rollstuhlgerechter Parkplatz:
-- nein". Both additions were confirmed by the site owner the same day.
--
-- The access statement is a note because the vocabulary has accessible-parking
-- but no negative counterpart. It says nothing about the entrance: the listing
-- does not either.
--
-- The tag is stored as a reviewed assignment first. entity_tags_before_write()
-- drops an unreviewed tag from an automated writer and queues it instead; a
-- reviewed one is kept, now and on later writes. An existing note is never
-- overwritten. A re-run changes nothing.

do $mig$
declare
  v_venue constant uuid := 'a7e780c7-dda9-40e6-bd39-796ba97038bf';
  v_tag   uuid;
begin
  perform set_config('app.actor', 'migration:99991798323807_book_and_xxx_trans_friendly_access_note', true);

  if not exists (select 1 from public.venues where id = v_venue and duplicate_of_id is null) then
    raise notice 'book-and-xxx: no live row, nothing to do';
    return;
  end if;

  select id into v_tag from public.unified_tags
   where slug = 'trans-friendly' and status = 'active' and merged_into_id is null;

  if v_tag is null then
    raise notice 'book-and-xxx: trans-friendly is not an active tag, tag skipped';
  else
    -- The owner's decision settles an open or rejected proposal for the same tag.
    update public.tag_suggestions set status = 'approved', reviewed_at = now()
     where entity_id = v_venue and entity_type in ('venue', 'venues')
       and tag_id = v_tag and status in ('pending', 'rejected');

    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
    values (v_tag, v_venue, 'venues', 'manual',
            jsonb_build_object(
              'source', 'Google Maps listing, screenshot 2026-12-26',
              'excerpt', 'Publikum: Sicherer Ort für Transgender',
              'origin', 'owner-confirmed'),
            now())
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = excluded.assignment_source,
          evidence = excluded.evidence,
          reviewed_at = excluded.reviewed_at
      where unified_tag_assignments.reviewed_at is null;

    update public.venues
       set tags = coalesce(tags, '{}') || array['trans-friendly']
     where id = v_venue and not ('trans-friendly' = any(coalesce(tags, '{}')));
  end if;

  update public.venues
     set accessibility_notes = 'No wheelchair-accessible parking (Google Maps listing, December 2026).'
   where id = v_venue and nullif(btrim(accessibility_notes), '') is null;
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id = 'a7e780c7-dda9-40e6-bd39-796ba97038bf' and duplicate_of_id is null
                and nullif(btrim(accessibility_notes), '') is null) then
    raise exception 'book-and-xxx: access note missing';
  end if;
  if exists (select 1 from public.unified_tags
              where slug = 'trans-friendly' and status = 'active' and merged_into_id is null)
     and exists (select 1 from public.venues
                  where id = 'a7e780c7-dda9-40e6-bd39-796ba97038bf' and duplicate_of_id is null
                    and not ('trans-friendly' = any(coalesce(tags, '{}')))) then
    raise exception 'book-and-xxx: trans-friendly missing from tags';
  end if;
end
$verify$;
