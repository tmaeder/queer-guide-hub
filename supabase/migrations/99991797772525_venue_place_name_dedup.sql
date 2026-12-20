-- Venue dedup, round 2: the same name at the same house number is one venue, contact
-- details or not.
--
-- 99991797770653 merged venues that share a phone number or a rare website. Measuring
-- the rest of the corpus (2026-12-20) found the larger class it left behind: two rows at
-- the same house number in the same city, under the same name fingerprint, with no
-- shared contact because one side simply has none.
--
--   same city + same house number + same name fingerprint           565 pairs
--     random sample of 60 read by hand: 57 the same venue. The 3 that were not:
--       "DIABOND" / "Hotel Diamond" (Tokyo, 3.7 km apart: a floor number read as a
--         house number, different street),
--       "Fake Club Bangkok" / "Sake Coffee Pub" (one edit apart at 4 characters),
--       a phone-number contradiction.
--   + no phone / place-id / unit / domain contradiction, compatible category,
--     and the street agrees (key containment, trigram word similarity >= 0.5, or the
--     two points within 150 m)                                        409 pairs
--     two further samples (80 + 66) read by hand: all the same venue.
--
-- Why the street test is that loose: street keys carry the city, the district and the
-- country ("waterkantstdewaterkantcapetownsouthafrica" / "waterkantstreetcape...") and
-- every abbreviation there is ("NE"/"North East", "C."/"Carrer de"), so plain containment
-- fails on 120 of the 565 even though almost all are the same venue. Proximity rescues
-- most of those; it is a POSITIVE signal only and never vetoes, because 2,665 venues sit
-- on shared centroid points and some true duplicates are kilometres apart.
--
-- CHANGES TO THE RULE (api_private.venue_premises_contact_identity, same name and
-- signature, so every caller -- auto-eligibility, the sweep arm, the write guard and
-- the daily job -- picks it up):
--   * categories only have to be COMPATIBLE, not equal. Measured, bar/club, bar/cruising,
--     sauna/cruising and restaurant/cafe/bar disagree on the same venue all the time
--     ("Hydrate" bar / "Hydrate Nightclub" club, "Basement" sauna / cruising). Hotel vs
--     bar does NOT match: "Legends Hotel" and its bar are separate listings on purpose.
--   * a one-edit name difference needs >= 6 characters when no contact is shared
--     ("fake"/"sake" is a different venue; "manno"/"mano" with one phone is not).
--   * new evidence path E3 (no shared contact): house numbers present and equal, AND the
--     street agrees by containment, word similarity >= 0.5, or distance < 150 m.
--
-- Not covered, deliberately: pairs where neither side has a house number. 139 such
-- same-name pairs exist; only 45 are within 50 m and the coordinates there are often a
-- city centroid, so proximity is not evidence. They stay with the review queue.
--
-- Version history of the rule: 99991797770653 (phone / rare domain), this file (place +
-- name without contact, compatible categories).

set local lock_timeout = '5s';

create or replace function api_private.venue_categories_compatible(a text, b text)
returns boolean language sql immutable set search_path = '' as $$
  select a is not null and b is not null and (
       a = b
    or (a in ('bar', 'club', 'cruising') and b in ('bar', 'club', 'cruising'))
    or (a in ('sauna', 'cruising') and b in ('sauna', 'cruising'))
    or (a in ('restaurant', 'cafe', 'bar') and b in ('restaurant', 'cafe', 'bar')))
$$;
revoke all on function api_private.venue_categories_compatible(text, text) from public, anon, authenticated;

create or replace function api_private.venue_premises_contact_identity(a jsonb, b jsonb)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_ga text; v_gb text; v_pa text; v_pb text; v_da text; v_db text;
  v_ph boolean; v_dom boolean := false; v_na int; v_nb int;
  v_ca text; v_cb text; v_fa text; v_fb text; v_ha text; v_hb text; v_ua text; v_ub text;
  v_sa text; v_sb text; v_street boolean; v_dm double precision;
begin
  if a is null or b is null then return false; end if;
  if coalesce(a->>'data_source', '') = 'refuge-restrooms' or coalesce(b->>'data_source', '') = 'refuge-restrooms' then
    return false;
  end if;
  if nullif(a->>'city_id', '') is null or a->>'city_id' is distinct from b->>'city_id' then return false; end if;
  if a->>'country_id' is distinct from b->>'country_id' then return false; end if;

  -- Contradictions veto everything below.
  v_ga := nullif(a#>>'{platform_ids,google}', ''); v_gb := nullif(b#>>'{platform_ids,google}', '');
  if v_ga is not null and v_gb is not null and v_ga <> v_gb then return false; end if;
  v_pa := nullif(btrim(a->>'phone_e164'), ''); v_pb := nullif(btrim(b->>'phone_e164'), '');
  if v_pa is not null and v_pb is not null and v_pa <> v_pb then return false; end if;
  v_ph := coalesce(v_pa = v_pb, false);
  v_ha := public.dedup_house_number(a->>'address'); v_hb := public.dedup_house_number(b->>'address');
  if v_ha is not null and v_hb is not null and v_ha <> v_hb then return false; end if;
  v_ua := (regexp_match(public.normalize_name(a->>'address'), '\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
  v_ub := (regexp_match(public.normalize_name(b->>'address'), '\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
  if v_ua is not null and v_ub is not null and v_ua <> v_ub then return false; end if;
  v_da := api_private.venue_domain_key(a->>'website_domain'); v_db := api_private.venue_domain_key(b->>'website_domain');
  if v_da is not null and v_db is not null and v_da <> v_db and not v_ph then return false; end if;

  -- Category and name come before the (slower) place evidence.
  v_ca := coalesce(nullif(a->>'category', ''),
    (select v.category from public.venues v where v.id = nullif(a->>'id', '')::uuid));
  v_cb := coalesce(nullif(b->>'category', ''),
    (select v.category from public.venues v where v.id = nullif(b->>'id', '')::uuid));
  if not api_private.venue_categories_compatible(v_ca, v_cb) then return false; end if;
  v_fa := array_to_string(public.dedup_core_tokens(a->>'name', a->>'city'), '');
  v_fb := array_to_string(public.dedup_core_tokens(b->>'name', b->>'city'), '');
  if coalesce(least(length(v_fa), length(v_fb)), 0) < 3 then return false; end if;
  -- Numbers in a name are identity: "SchwuZ (No.2)" is not "SchwuZ (No.3)".
  if regexp_replace(v_fa, '\D', '', 'g') <> regexp_replace(v_fb, '\D', '', 'g') then return false; end if;

  if v_da is not null and v_da = v_db then
    select count(*) into v_na from public.venues v
     where v.duplicate_of_id is null and v.website_domain = lower(a->>'website_domain');
    select count(*) into v_nb from public.venues v
     where v.duplicate_of_id is null and v.website_domain = lower(b->>'website_domain');
    v_dom := v_na <= 2 and v_nb <= 2;
  end if;

  if v_ph or v_dom then
    -- E1 shared phone: the street may be spelled differently. E2 shared rare domain:
    -- same premises required.
    if not v_ph and not api_private.same_venue_premises(a, b) then return false; end if;
    return v_fa = v_fb
        or (least(length(v_fa), length(v_fb)) >= 4 and extensions.levenshtein(v_fa, v_fb) <= 1);
  end if;

  -- E3 no shared contact: same house number, the street agrees, and a name that is
  -- equal or one edit apart at >= 6 characters.
  if v_ha is null or v_hb is null then return false; end if;
  if not (v_fa = v_fb or (least(length(v_fa), length(v_fb)) >= 6 and extensions.levenshtein(v_fa, v_fb) <= 1)) then
    return false;
  end if;
  v_sa := coalesce(public.dedup_street_key(a->>'address'), ''); v_sb := coalesce(public.dedup_street_key(b->>'address'), '');
  v_street := (least(length(v_sa), length(v_sb)) >= 6 and (position(v_sa in v_sb) > 0 or position(v_sb in v_sa) > 0))
    or (least(length(v_sa), length(v_sb)) >= 4 and
        case when length(v_sa) <= length(v_sb) then extensions.word_similarity(v_sa, v_sb)
             else extensions.word_similarity(v_sb, v_sa) end >= 0.5);
  if v_street then return true; end if;
  select public.haversine_m(va.latitude, va.longitude, vb.latitude, vb.longitude) into v_dm
    from public.venues va, public.venues vb
   where va.id = nullif(a->>'id', '')::uuid and vb.id = nullif(b->>'id', '')::uuid;
  return coalesce(v_dm < 150, false);
end $$;

-- Candidate pairs: same city and (same phone, or same house number with a name
-- fingerprint that is equal or one edit apart). The fingerprint prefilter uses the
-- cached core tokens so the identity function only sees plausible pairs.
create or replace function api_private.venue_premises_contact_pairs()
returns table(a_id uuid, b_id uuid, a_name text, b_name text)
language sql stable set search_path = '' as $$
  with live as materialized (
    select c.entity_id, c.city_id, c.house_number, c.document,
           nullif(btrim(c.document->>'phone_e164'), '') ph,
           array_to_string(c.core_tokens, '') fp
      from api_private.content_identity_cache c
      join public.venues v on v.id = c.entity_id
     where c.entity_type = 'venue' and c.city_id is not null
       and v.duplicate_of_id is null and v.closed_at is null
       and coalesce(v.review_status, '') <> 'archived'
       and v.data_source is distinct from 'refuge-restrooms'),
  cand as (
    select a.entity_id aid, b.entity_id bid from live a
      join live b on a.city_id = b.city_id and a.ph = b.ph and a.entity_id < b.entity_id
    union
    select a.entity_id, b.entity_id from live a
      join live b on a.city_id = b.city_id and a.house_number = b.house_number and a.entity_id < b.entity_id
     where length(a.fp) >= 3
       and (a.fp = b.fp
         or ((left(a.fp, 3) = left(b.fp, 3) or right(a.fp, 3) = right(b.fp, 3))
             and least(length(a.fp), length(b.fp)) >= 4 and extensions.levenshtein(a.fp, b.fp) <= 1)))
  select a.entity_id, b.entity_id, a.document->>'name', b.document->>'name'
    from cand k join live a on a.entity_id = k.aid join live b on b.entity_id = k.bid
   where api_private.venue_premises_contact_identity(a.document, b.document)
$$;
revoke all on function api_private.venue_premises_contact_pairs() from public, anon, authenticated;

-- The sweep's premises arm (added by 99991797770653) joins every anchor to every venue
-- at the same house number in its city and calls the identity rule on each pair. Now
-- that the rule has a no-contact path, a popular house number ("1" in Berlin) would
-- call it hundreds of times per anchor inside dedup_venue_batch's 45 s budget -- the
-- budget whose overrun auto-paused that job on 2026-12-19. Prefilter on what the rule
-- needs anyway: a shared phone, or name fingerprints that could be equal or one edit
-- apart (they then share their first or last three characters).
do $patch$
declare
  v_fn  constant regprocedure := 'api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure;
  v_src text; v_n int;
  v_old constant text := $s$   where api_private.venue_premises_contact_identity(a.document,b.document)
 ), docs as materialized ($s$;
  v_new constant text := $s$   where (a.document->>'phone_e164'=b.document->>'phone_e164'
     or left(array_to_string(a.core_tokens,''),3)=left(array_to_string(b.core_tokens,''),3)
     or right(array_to_string(a.core_tokens,''),3)=right(array_to_string(b.core_tokens,''),3))
   and api_private.venue_premises_contact_identity(a.document,b.document)
 ), docs as materialized ($s$;
begin
  if position('right(array_to_string(a.core_tokens' in
      regexp_replace(pg_get_functiondef(v_fn), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise notice 'sweep arm already prefiltered';
    return;
  end if;

  v_src := pg_get_functiondef(v_fn);
  v_n := (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old);
  if v_n <> 1 then
    raise exception 'sweep premises arm anchor found % times, expected exactly once (is 99991797770653 applied?)', v_n;
  end if;
  execute replace(v_src, v_old, v_new);
end $patch$;

do $verify$
begin
  -- P1: same house number, same name, no contact, street spelled two ways -> one venue.
  if not api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"Motzstr. 20, 10777 Berlin","name":"Romeo & Romeo","city":"Berlin","category":"restaurant"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"20B Motzstrasse, Berlin","name":"Romeo und Romeo","city":"Berlin","category":"cafe"}'::jsonb) then
    raise exception 'P1 failed: same place + same name without contact refused';
  end if;
  -- P2: one edit apart at 4 characters, no contact -> different venues (Fake / Sake).
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"60 Soi 4","name":"Fake Club","city":"X","category":"club"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"60 Soi 4","name":"Sake Club","city":"X","category":"club"}'::jsonb) then
    raise exception 'P2 failed: a one-edit short name without contact was accepted';
  end if;
  -- P3: hotel vs bar never match, even at one address with one name.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"31 Marine Parade","name":"Legends","city":"X","category":"hotel","phone_e164":"+441"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"31 Marine Parade","name":"Legends Bar","city":"X","category":"bar","phone_e164":"+441"}'::jsonb) then
    raise exception 'P3 failed: hotel and bar were treated as one venue';
  end if;
  -- P4: no contact and no house number -> not enough.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"Marine Parade","name":"Legends","city":"X","category":"bar"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"Marine Parade","name":"Legends Bar","city":"X","category":"bar"}'::jsonb) then
    raise exception 'P4 failed: a pair with no house number and no contact was accepted';
  end if;
  -- P5: the round-1 positive controls still hold.
  if not api_private.venue_premises_contact_identity(
       '{"city_id":"c2","country_id":"k1","address":"St. Jakob-Strasse 91","name":"Mann-O-Mann","city":"St. Gallen","category":"sauna","phone_e164":"+41712445464"}'::jsonb,
       '{"city_id":"c2","country_id":"k1","address":"St. Jakob-Strasse 91, 9000 St. Gallen, Switzerland","name":"Man-O-Man Sauna","city":"St. Gallen","category":"sauna","phone_e164":"+41712445464"}'::jsonb)
  or api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces Bar","city":"X","category":"bar","phone_e164":"+15550000000"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces","city":"X","category":"bar","phone_e164":"+15550000001"}'::jsonb) then
    raise exception 'P5 failed: round-1 controls changed';
  end if;
  -- P6: the sweep arm carries the prefilter.
  if position('right(array_to_string(a.core_tokens' in
      regexp_replace(pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P6 failed: sweep premises arm is not prefiltered';
  end if;
end $verify$;
