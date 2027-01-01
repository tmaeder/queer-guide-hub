-- Queer memorials were filed as venues; landmark pages had nothing to show.
--
-- Measured 2027-01-01: geo_places held 9 landmarks, 1 public, none with a
-- description, coordinates AND an address. Meanwhile the platform's real queer
-- landmarks (Stonewall National Monument, the Homomonument, Pink Triangle Park,
-- the National AIDS Memorial Grove, Thunderhead, the Pulse memorial, the Berlin
-- and Cologne memorials to gay victims of the Nazis, the Turing statue …) were
-- `venues` rows in category `outdoor`/`other`, rendered with bar-shaped pages
-- (hours, amenities, check-ins).
--
-- This moves 35 hand-reviewed rows into the landmark type and folds 4 duplicate
-- venue rows into them:
--   Berlin   c0186be1 -> 924bc73f  (same Tiergarten memorial; c0186be1 carried
--                                   the S-Bahn station as its address)
--   Cologne  5b964583 -> 4eaad7ca  (158 m apart, same Hohenzollern Bridge site)
--   SF       0e52a7a7 -> d3724a81  (6 m apart, Pink Triangle Memorial = Park)
--   Brighton 9144ff79 -> 71e90de0  ("Tay" IS the New Steine Gardens memorial)
--
-- Deliberately NOT moved (read by hand from the 76 name matches): funeral homes
-- and pet cemeteries, war/police memorials, parks with no queer link
-- (Tower Grove, Desert Memorial, Kurt Cobain), statues unrelated to queer
-- history, archived rows, Glide Memorial Church (a congregation, not a site),
-- the AIDS Memorial Quilt display programme (a programme), Rabin Square and
-- Puerta del Sol (the queer memorial could not be confirmed as a separate
-- site), and Lohana Berkins Monument (linked to a Spanish village; the
-- monument is in Argentina, so the row's geography is wrong).
-- Also left as venues after sourcing each text: "Federico García Lorca Plaque
-- (Hotel Continental)" — no source puts a Lorca plaque there (Hotel Continental
-- is Orwell's; Lorca's plaque is at the Hotel Majestic and carries no stated
-- queer framing) — and "LGBT Monument" on Calle del Sol, Santo Domingo, which
-- no source shows exists.
--
-- Nothing is deleted. Each venue is archived through decide_venue_nonvenue
-- (which records its prior state) and linked in venue_reclassification_links,
-- so the old /venues/<slug> URL — plus its renamed and merged-duplicate slugs —
-- 301s to /place/<slug> through venue_reclassification_redirects.
--
-- Boilerplate descriptions ("X is listed under Landmarks + Attractions in …",
-- "X is a location in …") are not carried over: they say nothing and would let
-- a page pass the "says why it matters" test in src/lib/landmarkContent.ts.

alter table public.venue_reclassification_links
  add column if not exists place_id uuid references public.geo_places(id);

alter table public.venue_reclassification_links
  drop constraint if exists venue_reclassification_links_check;
alter table public.venue_reclassification_links
  add constraint venue_reclassification_links_check
  check (num_nonnulls(organization_id, festival_id, place_id) = 1);

create or replace view public.venue_reclassification_redirects with (security_barrier=true) as
select r.old_slug,'organizations'::text as target_kind,o.slug as target_slug
from public.venue_reclassification_links r
join public.venues v on v.id=r.venue_id
join public.organizations o on o.id=r.organization_id
where r.old_slug is not null and v.review_status='archived' and v.safety_gated is not true
  and o.status='active' and o.duplicate_of_id is null and o.safety_gated is not true and o.slug is not null
union all
select r.old_slug,'festivals',f.slug
from public.venue_reclassification_links r
join public.venues v on v.id=r.venue_id
join public.festivals f on f.id=r.festival_id
where r.old_slug is not null and v.review_status='archived' and v.safety_gated is not true
  and f.listed and f.merged_into_id is null
  and not public.location_is_high_risk(f.country_id,f.city_id) and f.slug is not null
union all
-- A landmark answers for the venue's own slug, every slug renamed away from it,
-- and the slugs of venues already merged into it: once the keep row is
-- archived, the venue redirect resolver refuses it and falls through to here
-- with the ORIGINAL slug, so each of those must be a row.
select s.old_slug,'place',g.slug
from (
  select r.venue_id, r.place_id, r.old_slug
    from public.venue_reclassification_links r
   where r.place_id is not null and r.old_slug is not null
  union
  select r.venue_id, r.place_id, vsr.old_slug
    from public.venue_reclassification_links r
    join public.venue_slug_redirects vsr on vsr.venue_id = r.venue_id
   where r.place_id is not null
  union
  select r.venue_id, r.place_id, d.slug
    from public.venue_reclassification_links r
    join public.venues d on d.duplicate_of_id = r.venue_id
   where r.place_id is not null and d.slug is not null
) s
join public.venues v on v.id=s.venue_id
join public.geo_places g on g.id=s.place_id
join public.geo_landmark_profiles lp on lp.place_id=g.id
where v.review_status='archived' and v.safety_gated is not true
  and g.place_type='landmark' and g.duplicate_of_id is null and g.safety_gated is not true
  and lp.needs_review = false and g.slug is not null;

revoke all on public.venue_reclassification_redirects from public,anon,authenticated;
grant select on public.venue_reclassification_redirects to anon,authenticated,service_role;

do $move$
declare
  m record;
  v public.venues%rowtype;
  v_parent uuid;
  v_parent_type text;
  v_slug text;
  v_place uuid;
  v_desc text;
  v_res jsonb;
  v_moved int := 0;
  v_folded int := 0;
begin
  perform set_config('app.actor', 'migration:99991798799706_venue_memorials_to_landmarks', true);

  for m in
    select * from (values
      ('d3353fc7-8dac-486e-8559-d76bd646b564'::uuid,'monument'),
      ('7dea5b9f-0a3d-4a4a-8d86-1c78f94bc125','memorial'),
      ('5572028b-ed7d-4277-a663-3123a6465f7c','memorial'),
      ('2184f170-aca6-4849-8124-1f9a4a942983','monument'),
      ('35e3da3b-7d82-4dc3-be5c-0e32a01f6888','monument'),
      ('dc244c4e-9e95-457f-88ff-58c39d8a6a81','memorial'),
      ('924bc73f-9efe-4e41-a67f-cd9eb97b42a8','memorial'),
      ('4eaad7ca-1799-4915-8d65-4bff0ea23f50','memorial'),
      ('6c3745f3-f467-4b56-92e6-e78c0e9338eb','memorial'),
      ('71e90de0-06f7-4196-b6e1-fefe6cdfa346','memorial'),
      ('d7e14beb-dbb6-4822-8219-59ecde224412','building'),
      ('f6c9167a-0034-4f9a-a6ff-6255d33368a2','monument'),
      ('d154e17c-ba4a-4ba6-a754-6578244cd309','monument'),
      ('d3724a81-1052-4984-b2cb-1180a92a47ca','memorial'),
      ('70c3a224-9720-45df-88cb-d6c9f4e6eb14','memorial'),
      ('3636ddf6-44ef-4b43-854f-a1c78c611afe','memorial'),
      ('8bb83afd-f1f1-41ad-aeff-d9d8ecad9be5','memorial'),
      ('9b67883f-ef85-4b9e-abc3-5cb1f830b2ee','monument'),
      ('b01613d1-8d5f-4951-8207-b7a78d169f49','memorial'),
      ('ebfc1e4a-8c6c-4edf-bb87-a5f0ab47c5bb','memorial'),
      ('a9dadf66-fd7e-4645-ac81-b40524015223','memorial'),
      ('a6929a2c-46cd-45bd-8d68-eea286989f87','memorial'),
      ('1342cdb6-c21a-4321-8e1a-b801293878a5','memorial'),
      ('97f02c16-ce40-487b-a072-55646db79d8f','memorial'),
      ('2a468b89-8094-4a64-b88f-9f2c72d16f9a','memorial'),
      ('c1109e57-6480-4886-b07e-65a22fe530f8','monument'),
      ('92ba96bf-11d9-4701-8c68-47cddfd53a82','memorial'),
      ('eed931e4-9193-4d2d-8a19-596fb03234e0','memorial'),
      ('4643de1f-8225-4d76-b6df-0f6304b40a06','memorial'),
      ('6f167bf3-180b-486c-8b6b-ea4c071d44e7','memorial'),
      ('a2b8c0e7-bd1e-41c8-8c44-7de11c3df425','memorial'),
      ('292365d0-faf8-4231-aa6e-53d6eb386f28','monument'),
      ('a6071073-b5dc-42d0-89d7-a30ae5039895','memorial'),
      ('d834c471-efde-4efc-ac44-494bdee9bf32','monument'),
      ('f6bf2ac9-32a6-4097-819e-0ce27922bc09','memorial')
    ) as t(venue_id, kind)
  loop
    if exists (select 1 from public.venue_reclassification_links where venue_id = m.venue_id) then
      continue;  -- already moved (re-run)
    end if;
    select * into v from public.venues where id = m.venue_id;
    if not found or v.duplicate_of_id is not null or v.review_status = 'archived'
       or v.safety_gated or v.category not in ('outdoor','other') then
      raise notice 'skip %: changed since review', m.venue_id;
      continue;
    end if;

    if v.queer_village_id is not null
       and exists (select 1 from public.geo_places where id = v.queer_village_id and place_type = 'village') then
      v_parent := v.queer_village_id; v_parent_type := 'village';
    elsif exists (select 1 from public.geo_places where id = v.city_id and place_type = 'city') then
      v_parent := v.city_id; v_parent_type := 'city';
    else
      raise notice 'skip %: no city on the spine', m.venue_id;
      continue;
    end if;

    -- Prefer the slug without a numeric collision suffix when it is free
    -- (stonewall-national-monument-1 -> stonewall-national-monument).
    v_slug := regexp_replace(v.slug, '-[0-9]+$', '');
    if v_slug = '' or exists (select 1 from public.geo_places where slug = v_slug) then
      v_slug := v.slug;
    end if;
    if exists (select 1 from public.geo_places where slug = v_slug) then
      v_slug := v.slug || '-' || left(v.id::text, 8);
    end if;

    v_desc := nullif(btrim(v.description), '');
    if v_desc ~* '(is listed under|is an? (outdoor )?(location|space) in)' then
      v_desc := null;
    end if;

    insert into public.geo_places (place_type, parent_id, parent_type, name, slug, description,
                                   latitude, longitude, image_url, data_source)
    values ('landmark', v_parent, v_parent_type, v.name, v_slug, v_desc,
            v.latitude, v.longitude, v.images[1], 'venue_reclassification')
    returning id into v_place;

    insert into public.geo_landmark_profiles (place_id, landmark_kind, address, website, images, needs_review)
    values (v_place, m.kind, nullif(btrim(v.address), ''), nullif(btrim(v.website), ''),
            coalesce(v.images, '{}'), false);

    v_res := public.decide_venue_nonvenue(v.id, true, 'Moved to landmark ' || v_slug, true);
    if v_res->>'ok' is distinct from 'true' then
      raise exception 'archive of % failed: %', v.id, v_res;
    end if;

    insert into public.venue_reclassification_links (venue_id, old_slug, place_id)
    values (v.id, v.slug, v_place);
    v_moved := v_moved + 1;
  end loop;

  for m in
    select * from (values
      ('c0186be1-07cd-4300-9b2f-e545152a43c0'::uuid,'924bc73f-9efe-4e41-a67f-cd9eb97b42a8'::uuid),
      ('5b964583-5135-43d1-bb21-641c10175172','4eaad7ca-1799-4915-8d65-4bff0ea23f50'),
      ('0e52a7a7-4db8-4ada-84fa-c42a25be2a3a','d3724a81-1052-4984-b2cb-1180a92a47ca'),
      ('9144ff79-6aa6-40a2-90bc-33939919609f','71e90de0-06f7-4196-b6e1-fefe6cdfa346')
    ) as t(venue_id, into_venue)
  loop
    if exists (select 1 from public.venue_reclassification_links where venue_id = m.venue_id) then
      continue;
    end if;
    select place_id into v_place from public.venue_reclassification_links where venue_id = m.into_venue;
    select * into v from public.venues where id = m.venue_id;
    if v_place is null or not found or v.duplicate_of_id is not null
       or v.review_status = 'archived' or v.safety_gated then
      raise notice 'skip duplicate %', m.venue_id;
      continue;
    end if;
    v_res := public.decide_venue_nonvenue(v.id, true, 'Duplicate of a venue moved to a landmark', true);
    if v_res->>'ok' is distinct from 'true' then
      raise exception 'archive of % failed: %', v.id, v_res;
    end if;
    insert into public.venue_reclassification_links (venue_id, old_slug, place_id)
    values (v.id, v.slug, v_place);
    v_folded := v_folded + 1;
  end loop;

  raise notice 'moved % venues to landmarks, folded % duplicates', v_moved, v_folded;
end $move$;

do $verify$
declare v_bad int; v_links int;
begin
  select count(*) into v_links from public.venue_reclassification_links where place_id is not null;
  -- A database rebuilt from migrations has no venue rows, and then there is
  -- nothing to move; only a missing move of an existing memorial is a failure.
  if v_links = 0 and exists (select 1 from public.venues where id = '9b67883f-ef85-4b9e-abc3-5cb1f830b2ee') then
    raise exception 'P1 failed: no venue was moved to a landmark';
  end if;

  -- Every moved venue's own slug must resolve to a public landmark page.
  select count(*) into v_bad
    from public.venue_reclassification_links r
   where r.place_id is not null
     and not exists (select 1 from public.venue_reclassification_redirects x
                      where x.old_slug = r.old_slug and x.target_kind = 'place');
  if v_bad <> 0 then
    raise exception 'P2 failed: % moved venue slugs do not redirect to a landmark', v_bad;
  end if;

  -- Every landmark created here is public and on the spine.
  select count(*) into v_bad
    from public.venue_reclassification_links r
    join public.geo_places g on g.id = r.place_id
    join public.geo_landmark_profiles lp on lp.place_id = g.id
   where g.safety_gated or lp.needs_review or g.place_type <> 'landmark';
  if v_bad <> 0 then
    raise exception 'P3 failed: % moved landmarks are not public', v_bad;
  end if;

  -- The moved venues are gone from the venue directory.
  select count(*) into v_bad
    from public.venue_reclassification_links r
    join public.venues v on v.id = r.venue_id
   where r.place_id is not null and v.review_status is distinct from 'archived';
  if v_bad <> 0 then
    raise exception 'P4 failed: % moved venues are still live', v_bad;
  end if;
end $verify$;
