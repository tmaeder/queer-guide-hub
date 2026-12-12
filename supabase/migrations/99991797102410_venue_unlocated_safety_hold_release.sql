-- Release six hand-set safety holds on venues that have no location, and take
-- the five still published out of the directory.
--
-- release_gate_checks().city_safety_gate_drift is a CRITICAL gate. It has
-- reported venues = 6 since 2026-10-15. Each of the six has
-- safety_gated = true while country_id and city_id are both NULL, so
-- venue_is_safety_gated() (location_is_high_risk() OR category = 'cruising')
-- says false. None is a cruising venue.
--
-- How they got there: an owner-directed review on 2026-10-15
-- (enrichment_status.codex_place_identity_repair / codex_city_consolidation /
-- codex_unverified_location_retracted) detached each row from a wrong city and
-- kept a "protective safety hold". It set safety_gated directly. That column is
-- not in the BEFORE trigger's UPDATE OF list (zzzzzz_venues_safety_gated fires
-- on country_id, city_id, category, country, city, state), so nothing
-- recomputed it. The hold is also fragile: the next write to any of those
-- columns would have silently undone it.
--
-- The hold protects nothing. A venue with no location cannot be in a
-- criminalizing country as far as this system can tell, and the other 411
-- unlocated live venues are ungated. What the hold did do is keep five
-- content-free rows out of anon search. Releasing it alone would publish them,
-- so this file archives them in the same statement:
--
--   Kagawa Prefecture, East Gongrentiyuchang Road, Jianguo Road
--     Place names and roads, not venues. Same disposition as the fourth
--     Beijing shell, Chaoyang District, which the 2026-08-21 nonvenue triage
--     archived and which needs only the hold released here.
--   Dolphin (spartacus), Gay Associates (yelp)
--     Their only source rows carry no city, address, coordinates, website or
--     description. The "Brunswick" / "Chester" city text on the venue rows is
--     left over from the wrong city link the review detached. With no evidence
--     of where or what they are, there is nothing to publish.
--
-- Archiving is reversible: the prior review_status and seo_indexable are kept
-- under enrichment_status.nonvenue_candidate.archived (the shape the August
-- triage used), and the released hold is recorded under
-- enrichment_status.safety_hold_released. The city text is NOT touched:
-- writing `city` fires the geo-derive and safety triggers, which would re-link
-- a name the review deliberately detached.
--
-- Soft on preconditions: a row someone has since located, merged or
-- re-categorised is skipped, not forced. Hard on postconditions: none of the
-- six may still drift, and none may be published and unlocated.

do $$
declare
  v_ids uuid[] := array[
    'ee2c851e-d510-43dd-a2ac-18ee6af7ed73', -- Kagawa Prefecture
    '97e67047-9cd5-462f-8bf0-79dbfece7148', -- East Gongrentiyuchang Road
    'ea3ab29b-9a4f-4c6a-baff-99aeff5bca9f', -- Jianguo Road
    'c21a5ce3-2e67-434c-b50c-2c77e6b05e20', -- Chaoyang District (already archived)
    'c082074b-a8b3-4104-a41b-34cca82c1911', -- Dolphin
    '4852035c-7f6a-410c-ba43-3d454e8c050e'  -- Gay Associates
  ]::uuid[];
  v_nonvenue uuid[] := array[
    'ee2c851e-d510-43dd-a2ac-18ee6af7ed73',
    '97e67047-9cd5-462f-8bf0-79dbfece7148',
    'ea3ab29b-9a4f-4c6a-baff-99aeff5bca9f'
  ]::uuid[];
  v_done int;
begin
  perform set_config('app.actor', 'migration:99991797102410_venue_unlocated_safety_hold_release', true);

  update public.venues v
     set safety_gated = public.venue_is_safety_gated(v.country_id, v.city_id, v.category),
         review_status = 'archived',
         seo_indexable = false,
         enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb)
           || jsonb_build_object(
                'safety_hold_released', jsonb_build_object(
                  'at', now(),
                  'by', 'migration:99991797102410',
                  'from', v.safety_gated,
                  'reason', 'safety_gated was set by hand on a venue with no country or city; '
                         || 'venue_is_safety_gated() is false for it'))
           || case
                when v.review_status = 'archived' then '{}'::jsonb
                else jsonb_build_object(
                  'nonvenue_candidate', jsonb_build_object(
                    'status', 'confirmed',
                    'source', 'migration:99991797102410',
                    'reason', case when v.id = any (v_nonvenue)
                                   then 'place_name_not_venue'
                                   else 'no_location_evidence' end,
                    'note', case when v.id = any (v_nonvenue)
                                 then 'A prefecture or road name, not a venue.'
                                 else 'Source row carries no city, address, coordinates, website or description.' end,
                    'decided_at', now(),
                    'decided_by', 'internal',
                    'archived', jsonb_build_object(
                      'review_status', v.review_status,
                      'seo_indexable', v.seo_indexable)))
              end
   where v.id = any (v_ids)
     and v.duplicate_of_id is null
     and v.country_id is null
     and v.city_id is null
     and v.safety_gated
     and coalesce(v.category, '') <> 'cruising';

  get diagnostics v_done = row_count;
  raise notice 'venue_unlocated_safety_hold_release: % of % rows released', v_done, cardinality(v_ids);
end
$$;

do $verify$
declare
  v_ids uuid[] := array[
    'ee2c851e-d510-43dd-a2ac-18ee6af7ed73',
    '97e67047-9cd5-462f-8bf0-79dbfece7148',
    'ea3ab29b-9a4f-4c6a-baff-99aeff5bca9f',
    'c21a5ce3-2e67-434c-b50c-2c77e6b05e20',
    'c082074b-a8b3-4104-a41b-34cca82c1911',
    '4852035c-7f6a-410c-ba43-3d454e8c050e'
  ]::uuid[];
  v_bad bigint;
begin
  -- P1: none of the six still drifts from venue_is_safety_gated().
  select count(*) into v_bad
    from public.venues v
   where v.id = any (v_ids)
     and v.duplicate_of_id is null
     and v.safety_gated is distinct from
         public.venue_is_safety_gated(v.country_id, v.city_id, v.category);
  if v_bad <> 0 then
    raise exception 'P1 failed: % of the six venues still drift from venue_is_safety_gated()', v_bad;
  end if;

  -- P2: none of the six is published while ungated and unlocated.
  select count(*) into v_bad
    from public.venues v
   where v.id = any (v_ids)
     and v.duplicate_of_id is null
     and v.country_id is null
     and v.city_id is null
     and not v.safety_gated
     and v.review_status is distinct from 'archived';
  if v_bad <> 0 then
    raise exception 'P2 failed: % of the six are ungated, unlocated and still published', v_bad;
  end if;

  -- P3: every released hold is recorded on its row.
  select count(*) into v_bad
    from public.venues v
   where v.id = any (v_ids)
     and v.duplicate_of_id is null
     and v.country_id is null
     and v.city_id is null
     and not (coalesce(v.enrichment_status, '{}'::jsonb) ? 'safety_hold_released');
  -- Reported, not raised: a row another session released first is correct
  -- data that simply carries no stamp from this file.
  if v_bad <> 0 then
    raise notice 'P3: % unlocated rows of the six carry no safety_hold_released stamp', v_bad;
  end if;
end
$verify$;
