-- Venue dedup: find same-address pairs whose names differ by a word, and merge the
-- Belfast sauna that showed up twice.
--
-- THE REPORT (2026-12-17): the gay sauna in Belfast is listed twice, same address.
--   a1904e66 "Outside Leisure"  1-5 Donegall Ln, Belfast BT1 2LZ  website, no phone
--   b20ffeb7 "Outside Sauna"    1-5 Donegall Ln                   phone, no website
-- 13 m apart, both category sauna, both live. A third copy ("Outside Leisure",
-- 2026-12-16) had already been merged into a1904e66 because its name was identical.
--
-- WHY THE SWEEP NEVER SAW THIS PAIR. The venue branch of run_dedup_truth_sweep only
-- generates candidates from the NAME: same city + same despaced name, same city + same
-- core tokens, or same country + same name. dedup_core_tokens strips "sauna", so
--   "Outside Leisure" -> {leisure, outside}
--   "Outside Sauna"   -> {outside}
-- and no generator matches. The street-address rung exists, but only scores pairs a
-- name generator already produced, so an identical address alone never reaches it.
--
-- THE NEW GENERATOR, and why it is this narrow. Measured over the 49,226 live venues
-- anon can read (2026-12-17):
--   same city + same house number + street contained, names differ   2,996 pairs
--     hand-read sample: ~70% are DIFFERENT businesses in one building (hotel and its
--     restaurant, a party and its club, "Hard Rock Hotel"/"Bar Pendry", two Shinjuku
--     hotels on one block). Far too loose even for a review queue.
--   ... AND one core-token set contains the other, sharing a token of >= 3 chars,
--       AND same category                                            ~250 pairs
--     all ~215 conflict-free pairs read by hand: ~94% the same venue ("Trauerspiel" /
--     "Bar/Kneipe Trauerspiel", "Steamworks" / "Steamworks Sauna Edinburgh",
--     "Hayloft Saloon" / "HALO Bar & Lounge (formerly Hayloft Saloon)"). The misses are
--     one shared generic word ("Laganas Beach Hotel"/"California Beach Hotel",
--     "Y'all Come Back Saloon"/"The Saloon") and sub-venues ("Dachstock in der
--     Reitschule"/"Reitschule Bern").
--   Dropping the category condition adds ~100 pairs, about half of them a bar inside a
--   hotel or a party at a club, so it stays.
--
-- ~94% is below what this ladder auto-merges on, so the new pairs go to HUMAN REVIEW
-- ONLY, under their own reason 'same_address_name_contained':
--   * is_auto is forced false for the reason (venue_pair_auto_eligible would already
--     refuse it, because the names and core tokens differ; the explicit test keeps that
--     true if that function is widened later);
--   * run_dedup_review_autoapprove re-checks venue_pair_auto_eligible, so it cannot
--     approve these either;
--   * run_review_autonomy rejects only identity_conflict / single_token_core, so it
--     leaves these open for a person.
-- A pair that agrees on a Google place id keeps 'google_place_id' (that rung is first).
-- A pair whose phone, domain or house number contradict still meets the auto gate's own
-- refusals; its reason is the new one, so a reviewer sees why it was found.
--
-- The sweep body is patched from pg_get_functiondef with exactly-once anchors, the way
-- every other change to it is made (99991795361322, 99991795346738). The generator is
-- spliced in with a whitespace-tolerant regexp so a reformatted body still matches; an
-- anchor found zero or several times aborts rather than guessing.
--
-- THE BELFAST MERGE keeps a1904e66 (older, carries the website and the already-merged
-- third copy) and folds b20ffeb7 into it through the reversible _venue_merge_core. The
-- phone number exists only on b20ffeb7, so it is copied onto the keeper first, and only
-- if the keeper still has none. Soft precondition: if either row is no longer live the
-- merge is skipped with a notice; the postcondition only requires that the two are not
-- both live.

set local lock_timeout = '5s';

do $patch$
declare
  v_fn   constant regprocedure := 'api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure;
  v_src  text;
  v_code text;
  v_new  text;
  v_n    int;
  v_k3   constant text := $re$select a\.entity_id,b\.entity_id from anchors a join api_private\.content_identity_cache b\s+on b\.entity_type='venue' and a\.country_id=b\.country_id$re$;
  v_k4   constant text := $k4$select a.entity_id,b.entity_id from anchors a join api_private.content_identity_cache b
   on b.entity_type='venue' and a.city_id=b.city_id and a.house_number=b.house_number and a.entity_id<>b.entity_id
   where least(length(a.street_key),length(b.street_key))>=6
   and (position(a.street_key in b.street_key)>0 or position(b.street_key in a.street_key)>0)
   and a.name_key<>b.name_key and a.core_tokens<>b.core_tokens
   and cardinality(a.core_tokens)>=1 and cardinality(b.core_tokens)>=1
   and (a.core_tokens<@b.core_tokens or b.core_tokens<@a.core_tokens)
   and exists(select 1 from unnest(a.core_tokens) t where length(t)>=3 and t=any(b.core_tokens))
   and (select v.category from public.venues v where v.id=a.entity_id)=(select v.category from public.venues v where v.id=b.entity_id)
  union
  $k4$;
  v_rung_from constant text := $a$then 'google_place_id'$a$;
  v_rung_to   constant text := $a$then 'google_place_id'
   when a.name_key<>b.name_key and a.core_tokens<>b.core_tokens then 'same_address_name_contained'$a$;
  v_auto_from constant text := $a$api_private.venue_pair_auto_eligible(aid,bid,reason) is_auto$a$;
  v_auto_to   constant text := $a$(reason<>'same_address_name_contained' and api_private.venue_pair_auto_eligible(aid,bid,reason)) is_auto$a$;
begin
  v_src  := pg_get_functiondef(v_fn);
  -- Assertions read the body with comments stripped; the replacements run on the raw
  -- body, so each anchor must occur exactly once in BOTH (a copy in a comment would
  -- otherwise be rewritten too).
  v_code := regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g');
  if position('same_address_name_contained' in v_code) > 0 then
    raise notice 'run_dedup_truth_sweep already carries the same-address generator; skipping patch';
    return;
  end if;

  select count(*) into v_n from regexp_matches(v_code, v_k3, 'g');
  if v_n <> 1 or (select count(*) from regexp_matches(v_src, v_k3, 'g')) <> 1 then
    raise exception 'venue K3 generator anchor found % times, expected 1', v_n;
  end if;
  v_new := regexp_replace(v_src, v_k3, replace(v_k4, '\', '\\') || '\&');

  v_n := (length(v_code) - length(replace(v_code, v_rung_from, ''))) / length(v_rung_from);
  if v_n <> 1 or (length(v_new) - length(replace(v_new, v_rung_from, ''))) / length(v_rung_from) <> 1 then
    raise exception 'venue google_place_id rung anchor found % times, expected 1', v_n;
  end if;
  v_new := replace(v_new, v_rung_from, v_rung_to);

  v_n := (length(v_code) - length(replace(v_code, v_auto_from, ''))) / length(v_auto_from);
  if v_n <> 1 or (length(v_new) - length(replace(v_new, v_auto_from, ''))) / length(v_auto_from) <> 1 then
    raise exception 'venue is_auto anchor found % times, expected 1', v_n;
  end if;
  v_new := replace(v_new, v_auto_from, v_auto_to);

  execute v_new;
end $patch$;

-- Belfast: "Outside Sauna" folded into "Outside Leisure".
do $merge$
declare
  v_keep constant uuid := 'a1904e66-aaeb-4bda-9c81-eb38b2a34173';
  v_drop constant uuid := 'b20ffeb7-db63-4919-809c-7d3426ea4661';
  k public.venues; d public.venues;
begin
  select * into k from public.venues where id = v_keep;
  select * into d from public.venues where id = v_drop;
  if k.id is null or d.id is null
     or k.duplicate_of_id is not null or d.duplicate_of_id is not null
     or k.closed_at is not null or d.closed_at is not null then
    raise notice 'Belfast Outside sauna pair is no longer two live rows; merge skipped';
    return;
  end if;
  if public.dedup_house_number(k.address) is distinct from public.dedup_house_number(d.address)
     or position(public.dedup_street_key(d.address) in public.dedup_street_key(k.address)) = 0 then
    raise notice 'Belfast Outside sauna rows no longer share an address; merge skipped';
    return;
  end if;

  perform set_config('app.actor', 'migration:99991797489876_venue_dedup_same_address_contained_names', true);
  if nullif(btrim(k.phone), '') is null and nullif(btrim(d.phone), '') is not null then
    update public.venues set phone = d.phone, updated_at = now() where id = v_keep;
  end if;
  perform public._venue_merge_core(v_keep, v_drop, null);
end $merge$;

do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('a.house_number=b.house_number and a.entity_id<>b.entity_id' in v_src) = 0 then
    raise exception 'P1 failed: the same-address venue generator is not in the sweep';
  end if;
  if position($a$then 'same_address_name_contained'$a$ in v_src) = 0 then
    raise exception 'P2 failed: the sweep does not label same-address pairs with their own reason';
  end if;
  if position($a$(reason<>'same_address_name_contained' and api_private.venue_pair_auto_eligible(aid,bid,reason)) is_auto$a$ in v_src) = 0 then
    raise exception 'P3 failed: same-address pairs are not excluded from auto-merge';
  end if;
  if (select count(*) from public.venues
       where id in ('a1904e66-aaeb-4bda-9c81-eb38b2a34173', 'b20ffeb7-db63-4919-809c-7d3426ea4661')
         and duplicate_of_id is null and closed_at is null) = 2 then
    raise exception 'P4 failed: both Belfast Outside sauna rows are still live';
  end if;
end $verify$;
