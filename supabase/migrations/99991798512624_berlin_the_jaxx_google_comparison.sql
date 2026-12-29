-- The Jaxx, Berlin (67a1e0cc) compared with its Google Maps listing
-- (screenshots sent 2026-12-28). Same venue: phone, website and postcode agree
-- and the listing's plus code F8XX+6P lies 23 m from our point.
--
-- Changed: the name (sign, flyer and listing all say "The Jaxx"), the address
--   (ours held the directory heading "Sex Shops/Blue Movies"), the state, the
--   hours (Sunday opens at 12:00, not 13:00) as weekly slots, amenities, and the
--   tag `cruising`: the business calls itself "Cruising-Club und Shop". The tag
--   is a reviewed assignment, otherwise entity_tags_before_write() may drop it.
-- Merged: "The Jaxx Club" in Belper, England (ceb28c32). It is an import
--   accident: a Spartacus record without address or contact data whose country
--   code DE was geocoded as the British postcode DE56. The same import's second
--   copy already points at the Berlin row. Reversible with unmerge_venues.
-- Decided by the site owner on 2026-12-28: The Jaxx and Man Moviethek in Essen
--   (c3486c27) are both cruising bars: category bar plus the tag `cruising`. Not
--   the category `cruising`, which would hide the pages from signed-out visitors.
--   Man Moviethek already reads that way. Both are stamped as a decision, or
--   guard_venue_category_detail puts the imported category (shop) back. The Jaxx
--   has no sauna on the premises. The removed tag `sauna` is also stored as a
--   rejected suggestion, so an importer cannot add it back.
-- The listing does not tick "Sicherer Ort für Transgender", so no trans-friendly
--   tag.
--
-- The first deploy failed on 2026-12-29: another venue row for the same place
-- (8d76693c, visible to signed-in members only) made the content identity guard
-- refuse the corrected name or address. Those two are now skipped with a notice
-- while that row is live, so the rest applies and later migrations are not
-- blocked. Whether to merge the two rows is the site owner's decision.
--
-- Accessibility claims go to the review queue, never straight onto the row.
-- Updates are guarded on the current value, so a re-run changes nothing.

do $mig$
declare
  v_jaxx   constant uuid := '67a1e0cc-9ac4-4205-8974-41ff8ae14cfc';
  v_man    constant uuid := 'c3486c27-ba1f-4b52-addc-e6a13bca53c3';
  v_belper constant uuid := 'ceb28c32-6689-4a68-98b3-4d11bd58d5ad';
  v_src    constant text := 'Google Maps listing, screenshot 2026-12-28';
  v_tag    uuid;
  v_sauna  uuid;
begin
  perform set_config('app.actor', 'migration:99991798512624_berlin_the_jaxx_google_comparison', true);

  if not exists (select 1 from public.venues where id = v_jaxx and duplicate_of_id is null) then
    raise notice 'the-jaxx: no live row, nothing to do';
    return;
  end if;

  begin
    update public.venues set name = 'The Jaxx' where id = v_jaxx and name = 'The Jaxx Club';
  exception when unique_violation then
    raise notice 'the-jaxx: name kept, a second row for this venue exists (%)', sqlerrm;
  end;
  begin
    update public.venues set address = 'Motzstraße 19' where id = v_jaxx and address = 'Sex Shops/Blue Movies';
  exception when unique_violation then
    raise notice 'the-jaxx: address kept, a second row for this venue exists (%)', sqlerrm;
  end;
  update public.venues set state = 'Berlin' where id = v_jaxx and nullif(btrim(state), '') is null;

  update public.venues
     set hours = jsonb_build_object(
           'source', 'google_maps',
           'display', 'Daily 12:00-03:00',
           'regular', (select jsonb_agg(jsonb_build_object('day', d, 'open', '1200', 'close', '+0300') order by d)
                         from generate_series(1, 7) d),
           'observed_at', '2026-12-28T18:29:00Z')
   where id = v_jaxx and (hours is null or hours->>'source' = 'spartacus');

  update public.venues
     set amenities = array(select distinct unnest(coalesce(amenities, '{}') || array['beer','full-bar']) order by 1)
   where id = v_jaxx and not (coalesce(amenities, '{}') @> array['beer','full-bar']);

  select id into v_tag from public.unified_tags
   where slug = 'cruising' and status = 'active' and merged_into_id is null;
  -- A tag an editor rejected stays rejected.
  if v_tag is not null and not exists (
       select 1 from public.tag_suggestions
        where entity_id = v_jaxx and entity_type in ('venue', 'venues')
          and tag_id = v_tag and status = 'rejected') then
    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
    values (v_tag, v_jaxx, 'venues', 'manual',
            jsonb_build_object('source', v_src, 'excerpt', 'Vom Unternehmen: Cruising-Club Und Shop',
                               'origin', 'business-description'),
            now())
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = excluded.assignment_source,
          evidence = excluded.evidence,
          reviewed_at = excluded.reviewed_at
      where unified_tag_assignments.reviewed_at is null;
    update public.venues set tags = coalesce(tags, '{}') || array['cruising']
     where id = v_jaxx and not ('cruising' = any(coalesce(tags, '{}')));
  end if;

  update public.venues
     set category = 'bar',
         enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
           coalesce(enrichment_status->'category_backfill', '{}'::jsonb) || jsonb_build_object(
             'from', category, 'applied', 'bar', 'status', 'applied', 'source', 'owner_decision',
             'decided_at', now(), 'decided_by', 'owner'))
   where duplicate_of_id is null
     and ((id = v_jaxx and category = 'shop')
       or (id = v_man and category in ('shop', 'bar')
           and enrichment_status #>> '{category_backfill,decided_by}' is null));

  select id into v_sauna from public.unified_tags
   where slug = 'sauna' and status = 'active' and merged_into_id is null;
  if v_sauna is not null then
    insert into public.tag_suggestions
      (entity_type, entity_id, tag_id, suggested_tag_name, source, status, confidence, reason, reviewed_at)
    values ('venue', v_jaxx, v_sauna, 'sauna', 'entity-tag-rules-v1', 'rejected', 1,
            'Site owner, 2026-12-28: no sauna on the premises', now())
    on conflict (entity_id, entity_type, suggested_tag_name) do update
      set status = 'rejected', tag_id = excluded.tag_id, reason = excluded.reason, reviewed_at = excluded.reviewed_at
      where tag_suggestions.status <> 'rejected';
  end if;
  update public.venues set tags = array_remove(tags, 'sauna')
   where id = v_jaxx and 'sauna' = any(tags);

  -- Skipped once any proposal exists, decided or not.
  insert into public.entity_review_queue
    (entity_type, entity_id, field, proposed_value, citations, confidence, model, status)
  select 'venue', v_jaxx, 'accessibility_attributes',
         jsonb_build_object('value', jsonb_build_array('not-wheelchair-accessible', 'no-accessible-restroom')),
         jsonb_build_array(
           jsonb_build_object('slug', 'not-wheelchair-accessible', 'quote', 'Rollstuhlgerechter Eingang: nein', 'source', v_src),
           jsonb_build_object('slug', 'no-accessible-restroom', 'quote', 'Rollstuhlgerechtes WC: nein', 'source', v_src)),
         0.8, 'manual:google-maps-screenshot', 'open'
   where not exists (select 1 from public.entity_review_queue q
                      where q.entity_type = 'venue' and q.entity_id = v_jaxx
                        and q.field = 'accessibility_attributes');

  -- Only while the Belper row is still the empty import that was read.
  if exists (select 1 from public.venues
              where id = v_belper and duplicate_of_id is null and name = 'The Jaxx Club'
                and postal_code = 'DE56 1NP' and coalesce(btrim(address), '') = ''
                and website is null and phone is null) then
    perform public._venue_merge_core(v_jaxx, v_belper, null);
  end if;
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id = '67a1e0cc-9ac4-4205-8974-41ff8ae14cfc' and duplicate_of_id is null
                and (hours is null or hours->>'source' = 'spartacus')) then
    raise exception 'the-jaxx: stale hours still set';
  end if;
  if exists (select 1 from public.venues
              where id = '67a1e0cc-9ac4-4205-8974-41ff8ae14cfc' and duplicate_of_id is null
                and (category = 'shop' or 'sauna' = any(tags))) then
    raise exception 'the-jaxx: category shop or tag sauna still set';
  end if;
end
$verify$;
