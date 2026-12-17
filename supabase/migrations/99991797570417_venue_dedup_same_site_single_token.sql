-- Venue dedup: let a one-word name merge when the site itself agrees, and fold the
-- Belfast "The Kremlin" duplicate into "Kremlin".
--
-- THE REPORT (2026-12-17): the Belfast venue list shows the same club twice.
--   c690c557 "Kremlin"      kremlin-3     96 Donegall Street, Belfast BT1 2GW   club
--                           kremlin-belfast.com  +442890316060   54.6038956 / -5.9308422
--   988587a3 "The Kremlin"  the-kremlin   Donegall Street 96, BT1 2GW Belfast   club
--                           kremlin-belfast.com  (no phone)       54.603896  / -5.930842
-- Five earlier copies of "Kremlin" were already merged into c690c557. "The Kremlin"
-- arrived on 2026-11-18 and stayed live.
--
-- WHY THE SWEEP NEVER MERGES THIS PAIR. The sweep finds it (same city, same core
-- tokens {kremlin}), but api_private.venue_pair_auto_eligible refuses it twice:
--   1. the name gate: the despaced names differ ("thekremlin" / "kremlin") and the
--      shared core-token set has ONE token, below the >= 2 the gate asks for;
--   2. the premises gate: house numbers agree (96) but neither street key contains
--      the other ("donegallstreetbelfastbtgwunitedkingdom" / "donegallstreetbtgwbelfast"),
--      because the two sources order street, city and postcode differently.
-- The one-token guard exists for good reason: a single shared word is how two
-- different places look alike ("Jessheim Pride" / "Fredrikstad Pride").
--
-- THE NEW RULE: a pair with one shared core token passes both gates only when the
-- PLACE itself corroborates it, all of:
--   same core-token set (non-empty), same category, same website domain, same house
--   number, both coordinates present and < 50 m apart.
-- The existing refusals still run first in venue_pair_auto_eligible (different
-- country, different city, conflicting Google place id, conflicting phone).
--
-- MEASURED before writing it (2026-12-17, the 15,199 live venues anon can read that
-- carry a website domain and coordinates):
--   same city + same domain + < 50 m + despaced names differ + no phone conflict  637
--   ... AND same core-token set AND same house number                             67
--   ... AND same category                                                          54
-- All 54 were read by hand and all 54 are one venue listed twice ("The Stonewall Inn"
-- / "Stonewall Inn", "The Boilerhouse Sauna" / "The Boilerhouse", "Eagle Amsterdam" /
-- "The Eagle Amsterdam", "Spartacus Sauna" / "Club Spartacus"). The 13 the category
-- test removes include a hotel and the bar inside it ("REM Bar" / "REM Hotel",
-- "Bar Gaythering" / "Hotel Gaythering", "The Court" / "The Court Hotel"), which are
-- two listings by design, so the category condition stays. Safety-gated venues are
-- not readable by anon and are not in the sample.
-- Merges go through the reversible _venue_merge_core (details.moved, schema:1), so
-- unmerge_venues restores each one.
--
-- venue_pair_auto_eligible is patched from pg_get_functiondef with exactly-once
-- anchors; an anchor found zero or several times aborts rather than guessing.

set local lock_timeout = '5s';

create or replace function api_private.venue_same_site_corroborated(keep_id uuid, drop_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select cardinality(public.dedup_core_tokens(a.name, a.city)) >= 1
       and public.dedup_core_tokens(a.name, a.city) = public.dedup_core_tokens(b.name, b.city)
       and a.category is not null and a.category = b.category
       and nullif(a.website_domain, '') is not null and a.website_domain = b.website_domain
       and public.dedup_house_number(a.address) is not null
       and public.dedup_house_number(a.address) = public.dedup_house_number(b.address)
       and a.latitude is not null and a.longitude is not null
       and b.latitude is not null and b.longitude is not null
       and public.haversine_m(a.latitude::numeric, a.longitude::numeric,
                              b.latitude::numeric, b.longitude::numeric) < 50
    from public.venues a, public.venues b
    where a.id = keep_id and b.id = drop_id
  ), false)
$$;

revoke all on function api_private.venue_same_site_corroborated(uuid, uuid) from public, anon, authenticated;
grant execute on function api_private.venue_same_site_corroborated(uuid, uuid) to service_role;

do $patch$
declare
  v_fn   constant regprocedure := 'api_private.venue_pair_auto_eligible(uuid,uuid,text)'::regprocedure;
  v_src  text;
  v_code text;
  v_new  text;
  v_n    int;
  v_name_from constant text := $a$if public.dedup_despace(a->>'name')<>public.dedup_despace(b->>'name') and not ($a$;
  v_name_to   constant text := $a$if public.dedup_despace(a->>'name')<>public.dedup_despace(b->>'name') and not api_private.venue_same_site_corroborated(keep_id,drop_id) and not ($a$;
  v_ret_from  constant text := $a$return api_private.same_venue_premises(a,b) or$a$;
  v_ret_to    constant text := $a$return api_private.venue_same_site_corroborated(keep_id,drop_id) or api_private.same_venue_premises(a,b) or$a$;
begin
  v_src  := pg_get_functiondef(v_fn);
  -- Assertions read the body with comments stripped; the replacements run on the raw
  -- body, so each anchor must occur exactly once in BOTH.
  v_code := regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g');
  if position('venue_same_site_corroborated' in v_code) > 0 then
    raise notice 'venue_pair_auto_eligible already carries the same-site rule; skipping patch';
    return;
  end if;

  v_n := (length(v_code) - length(replace(v_code, v_name_from, ''))) / length(v_name_from);
  if v_n <> 1 or (length(v_src) - length(replace(v_src, v_name_from, ''))) / length(v_name_from) <> 1 then
    raise exception 'venue_pair_auto_eligible name-gate anchor found % times, expected 1', v_n;
  end if;
  v_n := (length(v_code) - length(replace(v_code, v_ret_from, ''))) / length(v_ret_from);
  if v_n <> 1 or (length(v_src) - length(replace(v_src, v_ret_from, ''))) / length(v_ret_from) <> 1 then
    raise exception 'venue_pair_auto_eligible premises anchor found % times, expected 1', v_n;
  end if;

  v_new := replace(replace(v_src, v_name_from, v_name_to), v_ret_from, v_ret_to);
  execute v_new;
end $patch$;

-- Belfast: "The Kremlin" folded into "Kremlin" (the keeper is older, carries the
-- phone and the five earlier merged copies).
do $merge$
declare
  v_keep constant uuid := 'c690c557-b6b7-4095-b0fb-5e21366b83ad';
  v_drop constant uuid := '988587a3-d911-4820-b8bc-053af291c0a0';
  k public.venues; d public.venues;
begin
  select * into k from public.venues where id = v_keep;
  select * into d from public.venues where id = v_drop;
  if k.id is null or d.id is null
     or k.duplicate_of_id is not null or d.duplicate_of_id is not null
     or k.closed_at is not null or d.closed_at is not null then
    raise notice 'Belfast Kremlin pair is no longer two live rows; merge skipped';
    return;
  end if;
  if not api_private.venue_same_site_corroborated(v_keep, v_drop) then
    raise notice 'Belfast Kremlin rows no longer agree on site, domain and category; merge skipped';
    return;
  end if;

  perform set_config('app.actor', 'migration:99991797570417_venue_dedup_same_site_single_token', true);
  perform public._venue_merge_core(v_keep, v_drop, null);
end $merge$;

do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('api_private.venue_pair_auto_eligible(uuid,uuid,text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('and not api_private.venue_same_site_corroborated(keep_id,drop_id) and not (' in v_src) = 0 then
    raise exception 'P1 failed: the name gate does not accept a same-site pair';
  end if;
  if position('return api_private.venue_same_site_corroborated(keep_id,drop_id) or api_private.same_venue_premises(a,b)' in v_src) = 0 then
    raise exception 'P2 failed: the premises gate does not accept a same-site pair';
  end if;
  -- Negative control: two different places sharing one word must stay apart.
  if api_private.venue_same_site_corroborated('c690c557-b6b7-4095-b0fb-5e21366b83ad',
                                              'a1904e66-aaeb-4bda-9c81-eb38b2a34173') then
    raise exception 'P3 failed: Kremlin and Outside Leisure read as the same site';
  end if;
  if (select count(*) from public.venues
       where id in ('c690c557-b6b7-4095-b0fb-5e21366b83ad', '988587a3-d911-4820-b8bc-053af291c0a0')
         and duplicate_of_id is null and closed_at is null) = 2
     and api_private.venue_same_site_corroborated('c690c557-b6b7-4095-b0fb-5e21366b83ad',
                                                 '988587a3-d911-4820-b8bc-053af291c0a0') then
    raise exception 'P4 failed: both Belfast Kremlin rows are still live';
  end if;
end $verify$;
