-- Venue commit uses the dedup match again, but only when the place agrees.
--
-- Since 20261211194716_duplicate_staging_and_alias_evidence the venue commit
-- ignores ingestion_staging.dedup_match_id: "staged candidate hints cannot
-- bypass current identity proof". The only remaining match paths are the
-- provider id and api_private.resolve_content_identity. That resolver needs a
-- category on the incoming document, and commit_venue_staging_item never
-- passes one (nor website_domain), so venue_premises_contact_identity always
-- returns false for a staged row (venue_categories_compatible(NULL, x) is
-- false). Feeds that ship no category (qmeet.nl places arrive as 'unknown')
-- can therefore only match by exact name + same city + same premises.
--
-- Result, measured 2026-12-22: 312 venues inserted since 2026-12-12 whose
-- staging row named a live existing venue as its dedup match, 104 of them
-- still live (the nightly dedup sweep merged the rest). Examples: Peacock bar
-- at Stratumseind 73, Eindhoven, and Café Albert at Gedempte Kattendiep 15,
-- Groningen, each inserted a second time from qmeet.nl.
--
-- The 2026-12-11 decision was right that the hint alone is not proof: among
-- the same 104, dedup had matched "Subway", "Midas" and "Meijer" to the same
-- chain at a different address. So the hint is used only when the row's own
-- data corroborates it, the same evidence venue_premises_contact_identity
-- accepts minus the category test:
--   * no contradiction: country, phone (E.164) and house number agree where
--     both sides have one;
--   * the name agrees: despaced name equal, or core name tokens equal or one
--     edit apart at >= 6 characters, with the same digits;
--   * the place agrees: coordinates within 150 m, or the same city with the
--     same house number and the same street.
-- Over the 104 live pairs this accepts 51, all read by hand as the same
-- venue, and refuses all three chains.
--
-- This file also merges the live duplicates that pass the same test (keeping
-- the older venue; merges are reversible with unmerge_venues). Pairs a human
-- marked distinct are skipped. Everything the test refuses is left to the
-- dedup sweep and review queue.
set local lock_timeout = '5s';

create or replace function api_private.staged_venue_match_corroborated(
  p_match uuid,
  p_name text,
  p_city text,
  p_city_id uuid,
  p_country_id uuid,
  p_address text,
  p_lat numeric,
  p_lng numeric,
  p_phone_e164 text
) returns boolean
language plpgsql
stable
set search_path = ''
as $fn$
declare
  m public.venues;
  v_xa text; v_xb text; v_fa text; v_fb text;
  v_ha text; v_hb text; v_sa text; v_sb text;
  v_dm double precision;
begin
  select * into m from public.venues
   where id = p_match and duplicate_of_id is null and closed_at is null;
  if not found then return false; end if;

  -- Contradictions veto everything below.
  if p_country_id is not null and m.country_id is not null and p_country_id <> m.country_id then
    return false;
  end if;
  if nullif(btrim(p_phone_e164), '') is not null and nullif(btrim(m.phone_e164), '') is not null
     and btrim(p_phone_e164) <> btrim(m.phone_e164) then
    return false;
  end if;
  v_ha := public.dedup_house_number(p_address);
  v_hb := public.dedup_house_number(m.address);
  if v_ha is not null and v_hb is not null and v_ha <> v_hb then return false; end if;

  -- The name must agree.
  v_xa := public.dedup_despace(p_name);
  v_xb := public.dedup_despace(m.name);
  v_fa := coalesce(array_to_string(public.dedup_core_tokens(p_name, p_city), ''), '');
  v_fb := coalesce(array_to_string(public.dedup_core_tokens(m.name, m.city), ''), '');
  if regexp_replace(v_fa, '\D', '', 'g') <> regexp_replace(v_fb, '\D', '', 'g') then return false; end if;
  if not coalesce(
       (nullif(v_xa, '') is not null and v_xa = v_xb)
       or (v_fa <> '' and v_fa = v_fb)
       or (least(length(v_fa), length(v_fb)) >= 6 and extensions.levenshtein(v_fa, v_fb) <= 1),
       false) then
    return false;
  end if;

  -- The place must agree: coordinates, or same city + house number + street.
  if p_lat is not null and p_lng is not null and m.latitude is not null and m.longitude is not null then
    v_dm := public.haversine_m(p_lat::numeric, p_lng::numeric, m.latitude::numeric, m.longitude::numeric);
    if v_dm < 150 then return true; end if;
  end if;
  if p_city_id is null or p_city_id is distinct from m.city_id or v_ha is null or v_hb is null then
    return false;
  end if;
  v_sa := coalesce(public.dedup_street_key(p_address), '');
  v_sb := coalesce(public.dedup_street_key(m.address), '');
  return (least(length(v_sa), length(v_sb)) >= 6 and (position(v_sa in v_sb) > 0 or position(v_sb in v_sa) > 0))
      or (least(length(v_sa), length(v_sb)) >= 4 and
          case when length(v_sa) <= length(v_sb) then extensions.word_similarity(v_sa, v_sb)
               else extensions.word_similarity(v_sb, v_sa) end >= 0.5);
end
$fn$;

revoke all on function api_private.staged_venue_match_corroborated(uuid, text, text, uuid, uuid, text, numeric, numeric, text) from public, anon, authenticated;

-- Commit: use the corroborated dedup match before the identity resolver.
do $patch$
declare
  v_old constant text := $old$  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('venue',$old$;
  v_new constant text := $new$  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table, 'venues') = 'venues'
     AND v_stage.dedup_status IN ('duplicate', 'merge_candidate') THEN
    SELECT c.id INTO v_existing_id
      FROM public.venues d JOIN public.venues c ON c.id = coalesce(d.duplicate_of_id, d.id)
     WHERE d.id = v_stage.dedup_match_id
       AND api_private.staged_venue_match_corroborated(c.id, v_name, v_loc->>'city', v_city_id, v_country_id,
             v_address, v_lat, v_lng, v_phone_n);
  END IF;
  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('venue',$new$;
  v_def text;
  v_code text;
begin
  v_def := pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure), '--[^\n]*', '', 'g');
  if position('staged_venue_match_corroborated' in v_code) > 0 then
    return; -- already applied
  end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_venue_staging_item: expected exactly one resolve_content_identity call';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

-- Merge the live duplicates the commit should not have created.
do $merge$
declare
  r record;
  v_merged int := 0;
  v_failed int := 0;
begin
  for r in
    select distinct on (n.id) n.id as drop_id, k.id as keep_id
      from public.ingestion_staging s
      join public.venues n on n.id = s.target_record_id
      join public.venues d on d.id = s.dedup_match_id
      join public.venues k on k.id = coalesce(d.duplicate_of_id, d.id)
     where s.target_table = 'venues'
       and s.disposition = 'inserted'
       and s.dedup_status in ('duplicate', 'merge_candidate')
       and coalesce(s.dedup_match_table, 'venues') = 'venues'
       and n.duplicate_of_id is null
       and k.id <> n.id
       and k.created_at < n.created_at
       and api_private.staged_venue_match_corroborated(k.id, n.name, n.city, n.city_id, n.country_id,
             n.address, n.latitude, n.longitude, n.phone_e164)
       and not exists (
         select 1 from public.dedup_review_queue q
          where q.entity_type = 'venue' and q.status = 'rejected' and q.decision_kind = 'human_distinct'
            and least(q.keep_id, q.drop_id) = least(k.id, n.id)
            and greatest(q.keep_id, q.drop_id) = greatest(k.id, n.id))
     order by n.id, k.created_at
  loop
    begin
      perform api_private.merge_venues(r.keep_id, r.drop_id);
      v_merged := v_merged + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise notice 'merge % into % failed: %', r.drop_id, r.keep_id, sqlerrm;
    end;
  end loop;
  raise notice 'venue duplicates merged: %, failed: %', v_merged, v_failed;
end $merge$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure), '--[^\n]*', '', 'g');
begin
  if position('api_private.staged_venue_match_corroborated(c.id, v_name' in v_code) = 0
     or position('v_stage.dedup_match_id' in v_code) = 0 then
    raise exception 'commit_venue_staging_item: corroborated dedup match missing after patch';
  end if;
  if position('staged_venue_match_corroborated' in v_code) > position('api_private.resolve_content_identity(''venue''' in v_code) then
    raise exception 'commit_venue_staging_item: the dedup match must be checked before the identity resolver';
  end if;
  if has_function_privilege('anon', 'api_private.staged_venue_match_corroborated(uuid, text, text, uuid, uuid, text, numeric, numeric, text)', 'execute') then
    raise exception 'staged_venue_match_corroborated must not be executable by anon';
  end if;
end $verify$;
