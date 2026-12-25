-- Geneva Frontrunners is an LGBTQ+ running club, not a place. The 360.ch
-- agenda feed committed its /lieu/ record as venue afe6ead0 ("Parc des
-- Bastions" is only the meeting point) and linked 108 weekly "Jogging
-- Session" events to it.
--
-- 1. Mint organization "Geneva Frontrunners" (role community, the role every
--    other Frontrunners club here carries), website from the 360.ch record.
-- 2. Link the venue to it and soft-archive the venue with the
--    nonvenue_candidate convention of 99991797410916 (reversible snapshot).
-- 3. Detach the events from the non-venue: venue_id NULL, venue_name
--    'Parc des Bastions' (the real meeting point; address and coordinates
--    stay), organizer_name 'Geneva Frontrunners'. events.organizer_id
--    references venues, so there is no org FK to set. Each event keeps its
--    before-row at enrichment_status.nonvenue_link_repair.
-- Idempotent: an existing org with this name is reused, and an
-- already-archived venue is left alone.

do $mig$
declare
  v_venue constant uuid := 'afe6ead0-a866-4c11-a3eb-f02aadea41be';
  v_org uuid;
  v_city uuid;
  v_country uuid;
  v_events int;
begin
  perform set_config('app.actor', 'migration:99991798212130_geneva_frontrunners_venue_to_organization', true);

  select city_id, country_id into v_city, v_country from public.venues where id = v_venue;
  if not found then
    raise notice 'geneva_frontrunners: venue % not found, nothing to do', v_venue;
    return;
  end if;

  select id into v_org from public.organizations
  where duplicate_of_id is null and lower(name) = 'geneva frontrunners' limit 1;
  if v_org is null then
    v_org := public.org_mint('Geneva Frontrunners', 'https://www.frontrunnersgeneva.com/',
      v_city, v_country, null, 'community',
      jsonb_build_object('source', 'agenda-360-ch', 'url', 'https://360.ch/lieu/geneva-frontrunners/',
                         'by', 'migration:99991798212130'));
  end if;

  update public.organizations set
    description = coalesce(description, 'LGBTQ+ running club in Geneva, part of the international Frontrunners network. Weekly runs start from Parc des Bastions.'),
    updated_at = now()
  where id = v_org;

  create temp table _fr_events on commit drop as
  select e.id, to_jsonb(e) before_row from public.events e where e.venue_id = v_venue;
  select count(*) into v_events from _fr_events;

  update public.events e set
    venue_id = null,
    venue_name = 'Parc des Bastions',
    organizer_name = coalesce(e.organizer_name, 'Geneva Frontrunners'),
    enrichment_status = coalesce(e.enrichment_status, '{}'::jsonb) || jsonb_build_object(
      'nonvenue_link_repair', jsonb_build_object('at', now(), 'by', 'migration:99991798212130', 'before', f.before_row)),
    updated_at = now()
  from _fr_events f where f.id = e.id;

  update public.venues v set
    review_status = 'archived',
    seo_indexable = false,
    needs_attention = false,
    organization_id = v_org,
    enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object(
      'nonvenue_candidate', coalesce(v.enrichment_status->'nonvenue_candidate', '{}'::jsonb) || jsonb_build_object(
        'status', 'confirmed', 'reason', 'source_describes_organization', 'source', 'source_review',
        'decided_at', now(), 'decided_by', 'internal', 'events_at_archive', v_events, 'forced', false,
        'organization_id', v_org,
        'archived', coalesce(v.enrichment_status #> '{nonvenue_candidate,archived}',
          jsonb_build_object('review_status', v.review_status, 'seo_indexable', v.seo_indexable)))),
    updated_at = now()
  where v.id = v_venue and v.review_status <> 'archived';

  raise notice 'geneva_frontrunners: org %, % events detached', v_org, v_events;
end $mig$;

do $verify$
declare v_bad int;
begin
  -- P1: the venue is archived, confirmed non-venue, linked to the org.
  select count(*) into v_bad from public.venues v
  where v.id = 'afe6ead0-a866-4c11-a3eb-f02aadea41be'
    and not (v.review_status = 'archived' and v.seo_indexable = false
             and v.enrichment_status #>> '{nonvenue_candidate,status}' = 'confirmed'
             and v.organization_id is not null);
  if v_bad <> 0 then raise exception 'geneva_frontrunners P1 failed: venue not archived/linked'; end if;

  -- P2: the organization exists, live, under this name.
  select count(*) into v_bad from public.venues v
  where v.id = 'afe6ead0-a866-4c11-a3eb-f02aadea41be'
    and not exists (select 1 from public.organizations o where o.id = v.organization_id
                    and o.duplicate_of_id is null and o.name = 'Geneva Frontrunners');
  if v_bad <> 0 then raise exception 'geneva_frontrunners P2 failed: organization missing'; end if;

  -- P3: no event points at the non-venue any more.
  select count(*) into v_bad from public.events where venue_id = 'afe6ead0-a866-4c11-a3eb-f02aadea41be';
  if v_bad <> 0 then raise exception 'geneva_frontrunners P3 failed: % events still linked', v_bad; end if;
end $verify$;
