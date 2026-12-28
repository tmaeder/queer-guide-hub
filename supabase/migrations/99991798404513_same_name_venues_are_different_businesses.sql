-- Thirteen company profiles were linked to a venue that only shares the name.
--
-- Each pair was checked by hand on 2026-12-27 against the stored source records
-- and, where it mattered, the business's own website. All are different
-- businesses in different cities. Three import records had also been folded
-- into the wrong namesake, so some venues showed the address, website and
-- phone number of another country.
--
-- 1. The namesakes are unlinked and lose a logo copied from the profile.
-- 2. Three profiles get the venue they describe as their main venue.
-- 3. Address and contact data of a namesake are replaced by the values of the
--    venue's own source record, or removed where that record has none.
-- 4. Source records move to the venue they describe, so that a later refresh
--    does not bring the wrong values back.
-- 5. Two duplicates are merged (reversible, venue_merge_audit) and one wrong
--    merge of two company profiles is undone.
-- 6. One venue has no evidence for its city: its records describe three other
--    places. It is archived, not deleted.
-- 7. One venue was public under "bar" although its own website and our second
--    record describe a cruising venue. It moves to that category, which puts
--    it behind the login and hides its address.
--
-- Every change requires the value found in the check, so a correction made in
-- the meantime stands, and nothing moves to a venue that does not exist in the
-- database at hand (test databases hold a part of the venues).
-- content_revisions keeps the previous values.

do $$
declare
  changed integer;
  audit uuid;
begin
  set local lock_timeout = '15s';
  perform set_config('app.actor', 'migration:same_name_venues_are_different_businesses', true);
  perform set_config('app.logo_quality_writer', 'on', true);

  -- The Graz profile was merged into its Zagreb namesake.
  select id into audit from public.entity_merge_audit
  where id = 'b0f99cf9-5ed9-45c0-aedb-e241a4980cad' and undone_at is null;
  if audit is not null then perform public.unmerge_entities(audit, false); end if;
  update public.organizations set address = 'Amruševa 10, Zagreb, Croatia', website = null, website_domain = null
  where id = '080a9b85-4bcd-4fe8-8f98-36ec282546ba' and address = 'Rebengasse 1';

  create temp table namesake (org_id uuid, venue_id uuid) on commit drop;
  insert into namesake values
    ('4fd07835-6bfd-4a01-9ab9-79d410b6042d', '511efe80-3c1b-4058-bf3e-b0ac3150194e'),
    ('baaecb2f-3a2b-445f-a0fd-91e9b5026144', 'ffd08802-c359-4732-b255-6d9303712b1f'),
    ('d5e5ee94-6d8a-4acf-9993-5509034b9893', 'b6182614-4f9a-459f-a9fd-b5abdeae6b47'),
    ('304baee8-92ae-4567-bd1a-a66f5b18fc5d', '4c288414-b664-4418-8f63-e5a59eb21b5a'),
    ('15d76fcb-a056-487d-be24-d7681e0a1b24', '2e35b337-37c6-4355-adfe-f8ede18e6b0d'),
    ('e5cc2705-3f9a-4f8c-ac28-96eba331d289', 'af63df6f-1ecb-4a84-9f92-2c570c526351'),
    ('6a04bd24-77ca-4523-bae7-58b8d91ef0c5', '456c9bd4-b5a7-490f-9ca4-fef2b2e86efa'),
    ('851c3840-f2de-4ea3-8318-e2a8fb584e14', '91a3fc4d-bea6-4031-8b34-e9670b096e22'),
    ('697eec5a-ae1d-4496-b142-fcdfe593fef7', '648a123c-08c0-4424-ad64-796f3a6460d0'),
    ('4685bf31-2b3b-406c-a8fc-911c32ca793f', '099a436b-9892-4619-a467-287c4a2ccf0e'),
    ('080a9b85-4bcd-4fe8-8f98-36ec282546ba', 'd6294f59-aed9-488d-8901-eb4d6989c5f1'),
    ('12013392-5d1c-4abc-a98b-426366341232', 'fc1428c3-565c-45fb-91bd-eacb6d634d03'),
    ('4f3547f3-b9f9-4661-8e05-8b46e1c980b6', 'f2462e96-64e5-4ddd-95e0-da4482756611');

  -- Main venues first: a profile must not point at a venue it no longer holds.
  update public.organizations o set primary_venue_id = v.id
  from (values
    ('d5e5ee94-6d8a-4acf-9993-5509034b9893'::uuid, '8213863c-2952-4e96-8775-021e72163c4c'::uuid),
    ('697eec5a-ae1d-4496-b142-fcdfe593fef7'::uuid, '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1'::uuid),
    ('4f3547f3-b9f9-4661-8e05-8b46e1c980b6'::uuid, 'acbcd915-a6c8-4b2c-9935-0ae246c810a3'::uuid)) m(org_id, venue_id)
  join public.venues v on v.id = m.venue_id and v.duplicate_of_id is null
  where o.id = m.org_id and v.organization_id = o.id
    and o.primary_venue_id in (select venue_id from namesake);
  -- This profile had inherited the namesake's phone number.
  update public.organizations set phone = null, field_provenance = field_provenance - 'phone'
  where id = '697eec5a-ae1d-4496-b142-fcdfe593fef7'
    and field_provenance #>> '{phone,source_id}' = '648a123c-08c0-4424-ad64-796f3a6460d0';

  update public.venues v set logo_url = null, logo_fetched_at = null,
    enrichment_status = (v.enrichment_status - 'logo_inherited') || jsonb_build_object('logo_inherited_removed',
      jsonb_build_object('at', now(), 'from', 'organizations:' || n.org_id, 'reason', 'foreign_company_profile'))
  from namesake n
  where v.id = n.venue_id and v.enrichment_status #>> '{logo_inherited,from}' = 'organizations:' || n.org_id;
  update public.venues v set organization_id = null
  from namesake n where v.id = n.venue_id and v.organization_id = n.org_id;
  get diagnostics changed = row_count;
  raise notice 'namesakes unlinked: %', changed;

  -- Values of a namesake replaced by the venue's own source record.
  update public.venues set latitude = -41.4855179, longitude = -72.9630477
  where id = 'ffd08802-c359-4732-b255-6d9303712b1f' and latitude > -20;
  update public.venues set address = 'Rozanova St., 4', website = null, website_domain = null, phone = null,
    description = null, star_rating = null
  where id = 'b6182614-4f9a-459f-a9fd-b5abdeae6b47' and phone = '+541147799396';
  update public.venues set address = 'Av. De los Deportes 110', website = null, website_domain = null, phone = null,
    description = null, star_rating = null, logo_url = null
  where id = 'f2462e96-64e5-4ddd-95e0-da4482756611' and phone = '+541148274828';
  update public.venues set category = 'bar'
  where id = '4d21264b-7da1-4a71-b265-3b1614dc70ec' and category = 'gallery';

  update public.venue_sources s set venue_id = m.venue_id, is_primary = false
  from (values
    ('8b5dd540-b100-4bf0-9e7b-a7a9d07cc6dd'::uuid, 'b6182614-4f9a-459f-a9fd-b5abdeae6b47'::uuid, '8213863c-2952-4e96-8775-021e72163c4c'::uuid),
    ('642cb032-3b96-4656-b072-e3918a492b97', 'b6182614-4f9a-459f-a9fd-b5abdeae6b47', '8213863c-2952-4e96-8775-021e72163c4c'),
    ('cec82b53-dc63-4eb3-8d3c-cad2615d598d', '648a123c-08c0-4424-ad64-796f3a6460d0', '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1'),
    ('38ac214f-27bb-4bca-9b2b-37085b5d6a0e', '648a123c-08c0-4424-ad64-796f3a6460d0', '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1'),
    ('e4c7743a-f691-4bbe-8e46-6f9596ae2179', 'f2462e96-64e5-4ddd-95e0-da4482756611', 'c7ba16c0-a859-4ec9-a365-4dd09833a8a4'),
    ('8f6ff5cb-c250-4867-a785-c00ea55893d0', 'f2462e96-64e5-4ddd-95e0-da4482756611', '2dcf2101-ad63-427a-a361-f1bb2caeb445')
  ) m(source_id, from_id, venue_id)
  where s.id = m.source_id and s.venue_id = m.from_id
    and exists (select 1 from public.venues t where t.id = m.venue_id);

  update public.venues set review_status = 'archived', needs_attention = false,
    enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('archived_without_evidence',
      jsonb_build_object('at', now(), 'reason', 'records describe other places, none in this city'))
  where id = '91a3fc4d-bea6-4031-8b34-e9670b096e22' and review_status = 'approved' and coalesce(address, '') = '';

  -- An import record of one city had been merged into the namesake of another.
  update public.venues set duplicate_of_id = '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1'
  where id = 'ac446229-b4af-40eb-9c1d-ef9ef6e3934f' and duplicate_of_id = '648a123c-08c0-4424-ad64-796f3a6460d0'
    and exists (select 1 from public.venues t where t.id = '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1');
  update public.venue_slug_redirects set venue_id = '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1'
  where old_slug = 'partners-3' and venue_id = '648a123c-08c0-4424-ad64-796f3a6460d0'
    and exists (select 1 from public.venues t where t.id = '12a6fc78-7d2d-4bed-abbf-c3498c51ebc1');

  -- Recorded as a decision: without it, guard_venue_category_detail returns to
  -- the category of the import records.
  update public.venues set category = 'cruising',
    description = 'Gay cruising bar with video cabins and a lounge.',
    enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
      coalesce(enrichment_status->'category_backfill', '{}'::jsonb) || jsonb_build_object(
        'from', category, 'applied', 'cruising', 'status', 'applied', 'source', 'owner_decision',
        'decided_at', now(), 'decided_by', 'owner'))
  where id = 'c7ba16c0-a859-4ec9-a365-4dd09833a8a4' and category = 'bar';

  -- Real duplicates: same address, same phone number or same website.
  if (select count(*) = 2 from public.venues where duplicate_of_id is null
      and id in ('32a5f4e6-4603-4f73-8742-faae88f54eb6', '648a123c-08c0-4424-ad64-796f3a6460d0')) then
    perform public._venue_merge_core('32a5f4e6-4603-4f73-8742-faae88f54eb6', '648a123c-08c0-4424-ad64-796f3a6460d0', null);
  end if;
  if (select count(*) = 2 from public.venues where duplicate_of_id is null
      and id in ('c7ba16c0-a859-4ec9-a365-4dd09833a8a4', 'acbcd915-a6c8-4b2c-9935-0ae246c810a3')) then
    perform public._venue_merge_core('c7ba16c0-a859-4ec9-a365-4dd09833a8a4', 'acbcd915-a6c8-4b2c-9935-0ae246c810a3', null);
  end if;
  -- Older addresses of a merged venue lead straight to the surviving one.
  update public.venue_slug_redirects r set venue_id = v.duplicate_of_id
  from public.venues v
  where v.id = r.venue_id and v.duplicate_of_id is not null
    and v.id in ('648a123c-08c0-4424-ad64-796f3a6460d0', 'acbcd915-a6c8-4b2c-9935-0ae246c810a3');

  if exists (select 1 from public.venues v join namesake n on n.venue_id = v.id and n.org_id = v.organization_id) then
    raise exception 'a namesake is still linked';
  end if;
  if exists (select 1 from public.organizations o join namesake n on n.org_id = o.id and n.venue_id = o.primary_venue_id) then
    raise exception 'a profile still has a namesake as main venue';
  end if;
  if exists (select 1 from public.venues where id = 'c7ba16c0-a859-4ec9-a365-4dd09833a8a4'
      and category = 'cruising' and (safety_gated is not true or address is not null)) then
    raise exception 'the cruising venue is not protected';
  end if;
end $$;
