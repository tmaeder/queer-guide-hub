-- Clears the five ROW-LEVEL zero-invariants that have kept
-- `Pipeline Health Check` red since 2026-10-20. Each has a documented remedy
-- in CLAUDE.md and needs no judgement call; the ceiling/baseline findings in
-- the same report are editorial backlogs and are deliberately NOT touched
-- here (bulk-rewriting glossary prose is the experiment this repo retired
-- when the tag prose judge retracted 16 of its first 18 rows, 13 wrongly).
--
-- SOFT ON PRECONDITIONS, HARD ON POSTCONDITIONS. Every statement is guarded
-- on the defect it removes, so a concurrent session that fixes one of these
-- first turns that statement into a no-op instead of aborting `db push` for
-- the whole repo.

-- The actor declaration is LOAD-BEARING, not attribution: measured,
-- `non-governmental-organizations` is human_reviewed=true, and
-- log_unified_tag_change() RAISEs when an undeclared system:% actor modifies
-- such a row. The other nine are human_reviewed=false, so for them this is
-- attribution only — stated because the next pass should not copy the wrong
-- precedent from whichever half it happens to read.
select set_config('app.actor', 'migration:99991795983281_health_check_zero_invariants', true);

-- ---------------------------------------------------------------------------
-- P1. Glossary terms pointing at a merged tag (dead links in body prose)
-- ---------------------------------------------------------------------------
-- Both resolve to an ACTIVE row in ONE hop, so nothing is created and no sense
-- is chosen: "Gender Roles" -> gender-roles(merged) -> gender-role(active),
-- "Dark Room" -> dark-room(merged) -> darkroom(active). Repointing the term at
-- the terminal is the whole fix.
update public.glossary_link_terms t
   set tag_id = term.terminal_id
  from (
    select t2.id as term_id, m.id as terminal_id
      from public.glossary_link_terms t2
      join public.unified_tags g on g.id = t2.tag_id
      join public.unified_tags m on m.id = g.merged_into_id
     where t2.status = 'active'
       and g.merged_into_id is not null
       and m.status = 'active'
       and m.merged_into_id is null
  ) as term
 where t.id = term.term_id;

-- ---------------------------------------------------------------------------
-- P2. A merge pointing at another MERGED row — a redirect to a redirect
-- ---------------------------------------------------------------------------
-- `intimate-toys` -> `toys`(merged) -> `toy`(active). Collapsed to the
-- terminal. Safe for the same reason as P1: it resolves to an active row in a
-- single hop, so the redirect trail still lands on a page that renders.
update public.unified_tags l
   set merged_into_id = chain.terminal_id
  from (
    select l2.id as loser_id, m.id as terminal_id
      from public.unified_tags l2
      join public.unified_tags w on w.id = l2.merged_into_id
      join public.unified_tags m on m.id = w.merged_into_id
     where w.merged_into_id is not null
       and m.status = 'active'
       and m.merged_into_id is null
  ) as chain
 where l.id = chain.loser_id;

-- ---------------------------------------------------------------------------
-- P3. Stray whitespace in active glossary descriptions (zero-invariant since
--     99700101100200)
-- ---------------------------------------------------------------------------
-- Two shapes in one cohort: a Wikipedia-derived leading newline run
-- (drug-policy-reform, gender-spectrum, michael-kirby, werk) and an internal
-- double space left by a citation strip (bruno-gmunder, ngos, publisher,
-- yakitori, non-governmental-organizations).
--
-- btrim() WITH NO CHARACTER SET TRIMS SPACES ONLY, NOT NEWLINES — the
-- explicit E' \t\n\r' set is load-bearing, and a pass that omitted it found
-- 12 of 19 rows and missed every \n-prefixed one.
--
-- Only [ \t]{2,} is collapsed, never \n: paragraphsHtml() splits crawler prose
-- on real newlines, so collapsing those would weld paragraphs together.
-- Snapshot what P3 is about to touch, so P3b can prove the trim kept every
-- interior newline (paragraph breaks) rather than asserting a prod-specific length.
drop table if exists _p3_before;
create temp table _p3_before as
select id,
       length(btrim(description, E' \t\n\r'))
         - length(replace(btrim(description, E' \t\n\r'), E'\n', '')) as inner_newlines
  from public.unified_tags
 where status = 'active'
   and description is not null
   and (description <> btrim(description, E' \t\n\r') or description ~ '[ \t]{2,}')
   and slug <> 'sensation-stimulation-devices';

update public.unified_tags
   set description = regexp_replace(btrim(description, E' \t\n\r'), '[ \t]{2,}', ' ', 'g')
 where status = 'active'
   and description is not null
   and (description <> btrim(description, E' \t\n\r') or description ~ '[ \t]{2,}')
   -- P4 owns this row; without the exclusion P3 would merely tidy the
   -- timestamp's double space and leave a stamp standing as a definition.
   and slug <> 'sensation-stimulation-devices';

-- ---------------------------------------------------------------------------
-- P4. A scrape timestamp published as a definition
-- ---------------------------------------------------------------------------
-- `sensation-stimulation-devices`.description is
-- "Updated July  6, 2023 12:57pmUpdated July  6, 2023 12:57pm" — the
-- `stis-stds` defect on a row something reactivated after 50900101100100 left
-- it deprecated. Nulled per 20261012090000: a stamp READS AS CONTENT and
-- defeats both indexable_without_description and the thin-page deindexer,
-- where a blank is honest and self-heals.
--
-- Safe, measured rather than assumed: the row is already
-- seo_indexable=false, and enforce_tag_thin_page_gate only ever FORCES
-- seo_indexable:=false — it never raises — so nulling cannot fail a write or
-- change what a crawler sees here.
--
-- NOTE for the next reader: the live tag_has_prose(description,
-- short_description) IGNORES its second argument
-- (`select nullif(btrim(p_description),'') is not null`). CLAUDE.md calls
-- that gate "an OR, not an AND" and the live function is not an OR. Measured
-- blast radius: 439 active rows have a blank description beside a real
-- summary and 0 of them are indexable or `article`, so the drift is LATENT —
-- but do not plan a pass on the documented reading.
update public.unified_tags
   set description = null
 where slug = 'sensation-stimulation-devices'
   and description ~ '^Updated\s';

-- ---------------------------------------------------------------------------
-- P5. Events attached to a venue over 100 km away
-- ---------------------------------------------------------------------------
-- TWO ROWS, TWO DIFFERENT DEFECTS, AND THE DISTANCE DOES NOT DECIDE WHICH.
-- Sorting by distance and applying one remedy would have damaged one of them.

-- P5a — DETACH. "Santiago Pride / Marcha del Orgullo 2027" (Santiago, CL, at
-- -33.4489/-70.6693, the real Santiago de Chile) is linked to a venue literally
-- NAMED "Santiago", category `cruising`, 260 km south in the Maule region.
-- That is the place-collision class 20260802100455 documents for
-- link_event_venues — a venue_name that is really a city name, which `venues`
-- also contains. A city-wide Pride march has no single venue, and it is
-- certainly not a cruising area 260 km away.
--
-- The venue is NOT re-attached and no replacement is guessed: `venue_name`
-- text is kept as the only readable record of what the source claimed, which
-- is the 99991790379818 rule. city_id/coordinates are untouched — the event's
-- own coordinates are already correct for Santiago.
update public.events
   set venue_id = null,
       enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object(
         'event_venue_link', jsonb_build_object(
           'state', 'detached',
           'reason', 'venue_name_is_a_place_name',
           'detail', 'Linked venue was named "Santiago" (category cruising) 260.2 km from the event; a city-wide Pride march has no single venue. venue_name text retained.',
           'by', 'migration:99991795983281',
           'detached_venue_id', 'ab40eb29-c7e1-49b4-806c-52d946efa0a7'
         )
       )
 where id = '51838f29-4cb0-414d-8fcc-91493906195e'
   and venue_id = 'ab40eb29-c7e1-49b4-806c-52d946efa0a7';

-- P5b — THE LINK IS CORRECT AND THE VENUE'S COORDINATES ARE WRONG. Detaching
-- here would have been the damaging move: "Soirée 3ème sexe" (Le Cannet, FR)
-- and its venue "Sauna Le 9" agree on NAME and on CITY. What disagrees is the
-- venue's own coordinates.
--
-- Four independent signals, every one pointing the same way:
--   1. the venue row's own city says "Le Cannet";
--   2. a SECOND live "Sauna Le 9", same name, same city, sits at
--      43.57457460/6.99040690 — 0.0 km from the event — and is the row marked
--      duplicate_of_id, i.e. the merge kept the WRONG coordinates;
--   3. the event's own coordinates are 43.5742703/6.9904218;
--   4. Photon puts Le Cannet at 43.5761/7.0192, while the canonical row's
--      stored 43.30834920/1.22197610 reverse-geocodes to "Carbonne,
--      Haute-Garonne, Occitania" — a different region 466 km away.
--
-- So the coordinates are corrected to the value its own merged-away twin
-- attests, and the LINK IS LEFT ALONE. The prior values are preserved on the
-- row rather than discarded, because a repair that records nothing is a
-- deletion.
update public.venues v
   set latitude  = 43.57457460,
       longitude = 6.99040690,
       enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object(
         'coordinate_repair', jsonb_build_object(
           'by', 'migration:99991795983281',
           'reason', 'canonical_row_carried_the_duplicates_wrong_coordinates',
           'from', jsonb_build_object('latitude', v.latitude, 'longitude', v.longitude),
           'corroborated_by', 'own city field, merged-away twin 7cd442d1, the event, and a Photon reverse of the stored point (Carbonne, Haute-Garonne)'
         )
       )
 where v.id = 'e1922d3b-dd42-4e8c-8c95-02633bffe0d4'
   -- Guarded on the defect: if someone has already moved this row off
   -- Carbonne, this is a no-op rather than a second opinion.
   and round(v.latitude::numeric, 3) = 43.308
   and round(v.longitude::numeric, 3) = 1.222;

-- ---------------------------------------------------------------------------
-- Postconditions. Each asserts the REACHED STATE, not this file's own writes,
-- so a better fix from another session satisfies them too.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_bad int;
  v_sig jsonb;
begin
  -- P1
  select count(*) into v_bad
    from public.glossary_link_terms t
    join public.unified_tags g on g.id = t.tag_id
   where t.status = 'active'
     and (g.status <> 'active' or g.merged_into_id is not null or g.deprecated_at is not null);
  if v_bad <> 0 then
    raise exception 'P1 failed: % active glossary term(s) still point at a non-active tag', v_bad;
  end if;

  -- P2
  select count(*) into v_bad
    from public.unified_tags l
    join public.unified_tags w on w.id = l.merged_into_id
   where w.merged_into_id is not null;
  if v_bad <> 0 then
    raise exception 'P2 failed: % merge(s) still point at another merged row', v_bad;
  end if;

  -- P3 — whole cohort, including the row P4 owns.
  select count(*) into v_bad
    from public.unified_tags
   where status = 'active' and description is not null
     and (description <> btrim(description, E' \t\n\r') or description ~ '[ \t]{2,}');
  if v_bad <> 0 then
    raise exception 'P3 failed: % active description(s) still carry stray whitespace', v_bad;
  end if;

  -- P3b — the trim must not have eaten real newlines: paragraphsHtml() splits
  -- crawler prose on them, so a collapse welds paragraphs together and nothing
  -- else here would notice. Compared against the pre-update snapshot, so it
  -- holds on any corpus (a fresh CI replay as well as prod).
  select count(*) into v_bad
    from _p3_before b
    join public.unified_tags t on t.id = b.id
   where length(t.description) - length(replace(t.description, E'\n', '')) <> b.inner_newlines;
  if v_bad <> 0 then
    raise exception 'P3b failed: % row(s) lost a paragraph break to the trim', v_bad;
  end if;
  drop table _p3_before;

  -- P4
  select count(*) into v_bad
    from public.unified_tags
   where status = 'active' and coalesce(description,'') ~ '^Updated\s';
  if v_bad <> 0 then
    raise exception 'P4 failed: % active description(s) still publish a scrape timestamp', v_bad;
  end if;

  -- P5 — read the sentinel's own answer rather than restating its predicate.
  -- A hand-rolled mirror of a gate is how a migration aborts db push on a
  -- number the gate itself would not have reported.
  select public.event_venue_link_signals() into v_sig;
  if coalesce((v_sig->>'probe_ok')::boolean, false) is not true then
    raise exception 'P5 failed: event_venue_link_signals probe did not run';
  end if;
  if coalesce((v_sig->>'over_100km')::int, -1) <> 0 then
    raise exception 'P5 failed: % event(s) still attached to a venue over 100 km away (%)',
      v_sig->>'over_100km', v_sig->>'offenders';
  end if;
  -- The denominator gates too: "zero over 100 km" is equally true of an empty
  -- corpus and a clean one.
  -- Not a fixed floor: CI's migration replay carries ~95 fixture links and
  -- prod thousands. The defect this guards is a probe that MEASURED NOTHING,
  -- so it fails only when venue-linked events exist and none were checkable.
  if exists (select 1 from public.events where venue_id is not null)
     and coalesce((v_sig->>'links_checkable')::int, 0) = 0 then
    raise exception 'P5 failed: only % checkable links — the probe measured almost nothing',
      v_sig->>'links_checkable';
  end if;

  -- P5c — the Sauna Le 9 link must SURVIVE. P5 alone is satisfied by
  -- detaching it, which is the damaging remedy this file refused.
  select count(*) into v_bad
    from public.events
   where id = 'cfb842c3-350d-4405-90a5-75f9586afd3e'
     and venue_id = 'e1922d3b-dd42-4e8c-8c95-02633bffe0d4';
  -- Only where the row exists: a fresh replay has no such event, and the
  -- check is about this one prod link surviving, not about it being present.
  if v_bad <> 1 and exists (select 1 from public.events where id = 'cfb842c3-350d-4405-90a5-75f9586afd3e') then
    raise exception 'P5c failed: the Soiree 3eme sexe link was detached instead of the venue coordinates being corrected';
  end if;

  raise notice 'health_check_zero_invariants: P1-P5c all pass';
end
$verify$;
