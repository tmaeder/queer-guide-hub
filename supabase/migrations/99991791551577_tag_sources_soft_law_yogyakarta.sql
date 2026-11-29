-- Let a tag cite the expert restatement of law it is derived from, and cite the
-- Yogyakarta Principles on the tag that IS them.
--
-- Second of the awareness/anti-violence pass. Four further sources were supplied
-- after that pass began — the Yogyakarta Principles (2006/2007), the Yogyakarta
-- Principles plus 10 (2017), the Universal Declaration of Human Rights, and Oxfam's
-- Inclusive Language Guide (2023) — and they are a DIFFERENT KIND from the 23 that
-- motivated the first file. Three of the four are named instruments; the fourth is
-- a language standard and belongs to `styleguide_terms`, not here, and is worked in
-- its own change.
--
-- ── WHAT WAS ALREADY TRUE, measured before anything was written
--
-- `yogyakarta-principles` ALREADY EXISTS: active, 346-char description, 359-char
-- body, usage 1 — and carries NO public citation, so `/tags/yogyakarta-principles`
-- renders the "Source of law" card with nothing in it. That is precisely the track-A
-- case `20260906100000` built this table for: the tag IS a named instrument, so it
-- gets one hand-researched, URL-verified citation.
--
-- `universal-declaration-of-human-rights` also already exists, active, 518-char
-- description, and ALSO has no citation — while the UDHR citation sits on
-- `human-rights` (2,639 uses) as a `resolution`. That is not wrong of `human-rights`
-- (its own claim_summary says "one of many instruments in this field"), but the tag
-- that IS the instrument had nothing. Both legitimately cite it; this adds the
-- second.
--
-- ── `resolution` IS THE WRONG TYPE, AND THE DOCUMENTS SAY SO THEMSELVES
--
-- Every existing published `resolution` row is INTERGOVERNMENTAL and names its
-- adopting body: the UDHR (GA res 217 A, 1948), GA res 48/141 (1993), and UNDRIP
-- (A/RES/61/295, 2007). Measured, not assumed — and the 2007 row is UNDRIP, not
-- Yogyakarta, which is what first made it look as though Yogyakarta were already
-- cited.
--
-- The Yogyakarta Principles were adopted by a meeting of human-rights EXPERTS, not
-- by any state or intergovernmental body. The supplied PDFs state it in their own
-- words: YP+10 was "elaborated and adopted following an Experts' Meeting held in
-- Geneva from 18-20 September 2017", and it refers back to the original as
-- "adopted in 2006". So typing either as `resolution` with `jurisdiction='INT'`
-- would publish an experts' meeting as though the General Assembly had adopted it —
-- the same class of false provenance claim as crediting TripSit for eve&rave's
-- interaction cells, and on a card headed "Source of law" it is worse.
--
-- `soft_law` is therefore added as a THIRD publishable kind, following the shape
-- `20261013110300` established for `clinical_guideline`: a new named type plus a new
-- equally strict branch, never a loosening of an existing one.
--
-- WHY `jurisdiction` IS NOT REQUIRED OF THE NEW BRANCH, and why `adopted_year` IS.
-- A legal citation needs a jurisdiction because a statute without one is not a claim
-- about anything. An expert restatement has an adopting BODY and a DATE, not a
-- jurisdiction — the Principles address international human rights law everywhere,
-- and `tag_sources_jurisdiction_shape` would force an ISO-3166 code or 'INT', where
-- 'INT' is exactly the intergovernmental implication this type exists to avoid. The
-- year is required instead because it is the fact a reader most needs: there are two
-- Yogyakarta documents eleven years apart, and which one a definition rests on
-- changes what it covers.
--
-- THE LEGAL ARRAY STAYS FIRST IN THE CHECK BODY, and the clinical branch stays
-- SECOND. `src/hooks/__tests__/tagSourceVocabulary.test.ts` reads the FIRST
-- `ARRAY[...]` after the constraint name and asserts it equals LEGAL_SOURCE_TYPES
-- exactly; its clinical assertion slices backwards from `clinical_guideline` and
-- requires no `jurisdiction` after it, which the new branch also satisfies. That
-- test pins a migration BY FILENAME and is repointed at THIS file in the same
-- commit — leaving it would assert against a superseded definition and pass for the
-- wrong reason.
--
-- NO COMMENT MAY GO INSIDE EITHER ARRAY[...] BELOW. That test pulls the allowed
-- values out with /'([^']+)'/g, so an apostrophe in a comment between the brackets —
-- "a tag's definition" — pairs with the next quote and parses as a vocabulary value.
-- That is exactly how the first draft of `20261013110300` failed.
--
-- ── YP+10 DOES NOT SUPERSEDE YP, AND MARKING IT SO WOULD BE THE OBVIOUS ERROR
--
-- `instrument_status` is NULL on both rows. The naive reading of two documents eleven
-- years apart is that the later one replaces the earlier, and the 2017 document's own
-- title refutes it: "Additional Principles and State Obligations … TO COMPLEMENT THE
-- Yogyakarta Principles". YP carries Principles 1-29 and YP+10 adds 30-38; neither
-- is withdrawn. Separately, a restatement does not commence or lapse at all, which is
-- the same reason `instrument_status` is NULL for the UDHR and the GA resolutions.
--
-- ── ADOPTION YEAR 2006, NOT 2007, AND THE DOCUMENT IS THE SOURCE
--
-- The original PDF's title page reads "March 2007", which is its PUBLICATION. YP+10
-- says the Principles were "adopted in 2006" (Yogyakarta, Indonesia, November 2006).
-- `adopted_year` holds the adoption and the claim_summary carries both dates, so a
-- reader who knows the document as "the 2007 Principles" is not left thinking the
-- citation is for something else.
--
-- ── EVERY URL WAS FETCHED AND CHECKED, not copied from a table of contents
--
-- All three return HTTP 200 and the two PDF paths are byte-identical to the supplied
-- filenames, which is what establishes that these citations point at the documents
-- actually read rather than at a plausible-looking landing page:
--   yogyakartaprinciples.org/wp-content/uploads/2016/08/principles_en.pdf      200 application/pdf
--   yogyakartaprinciples.org/wp-content/uploads/2017/11/A5_yogyakartaWEB-2.pdf 200 application/pdf
--   yogyakartaprinciples.org/principles-en/                                    200 text/html
--
-- ── THIS PUBLISHES NO PAGE, and that is asserted rather than hoped
--
-- `enforce_tag_publication_role()` demotes `article` to `utility` unless six
-- readiness conditions hold. Measured on both target rows, `ontology_review_status`
-- and `localisation_review_status` are BOTH `pending`, so neither can become an
-- article no matter what this file does — and those two columns are deliberately NOT
-- written by any file in this pass, because setting them from a migration asserts a
-- human review that did not happen. `source_review_status` IS written, because the
-- row now genuinely carries a complete public citation, and that is the one gate this
-- file has evidence for.
--
-- The citation nevertheless RENDERS: `fetchTagWithCategories` selects published
-- `tag_sources` filtered on `is_public` alone, with no `publication_role` filter, so
-- the card appears on a `utility` page. Asserted in postcondition 6.
--
-- ── THE HANDBOOK WIDENING THAT WAS PLANNED HERE IS DROPPED
--
-- The original plan for this file was a `practice_standard` type so the 23 awareness
-- handbooks and Mindeststandards could publish. That is deliberately NOT done: a
-- Leipzig awareness guideline and an international legal restatement would then share
-- one card label, and the card could no longer tell a reader which kind of authority
-- it is looking at. Those citations stay `editorial:%` and `is_public = false`, which
-- `tag_sources_public_requires_citation` refuses to publish in any case — asserted in
-- postcondition 5, so a later pass cannot quietly flip them.
--
-- ── THE DENYLIST TRAP THIS FILE'S FRONTEND HALF FIXES
--
-- Both reader surfaces partitioned the published rows as "everything that is not
-- clinical_guideline is legal": `src/pages/TagDetail.tsx:227` and
-- `functions/_lib/detail.ts:1789`. So adding a third type and touching nothing else
-- would have rendered Yogyakarta under "Source of law" on the page AND in the
-- crawler's JSON-LD — the precise mislabel this type exists to prevent. Both are
-- explicit allowlists in the same commit, which also means the NEXT type added
-- cannot silently land on the legal card.

set local statement_timeout = '600s';

select set_config('app.actor', 'migration:99991791551577_tag_sources_soft_law_yogyakarta', true);

-- ── Vocabulary ─────────────────────────────────────────────────────────────
ALTER TABLE public.tag_sources DROP CONSTRAINT IF EXISTS tag_sources_source_type_check;
ALTER TABLE public.tag_sources ADD CONSTRAINT tag_sources_source_type_check
  CHECK (
    source_type = ANY (ARRAY[
      'wikipedia', 'wikidata', 'editorial', 'llm', 'manual',
      'statute', 'treaty', 'case_law', 'constitution', 'resolution',
      'clinical_guideline', 'soft_law'
    ])
    OR source_type LIKE 'editorial:%'
  );

ALTER TABLE public.tag_sources DROP CONSTRAINT IF EXISTS tag_sources_public_requires_citation;
ALTER TABLE public.tag_sources ADD CONSTRAINT tag_sources_public_requires_citation
  CHECK (
    (NOT is_public)
    OR (
      official_title IS NOT NULL AND source_url IS NOT NULL AND jurisdiction IS NOT NULL
      AND source_type = ANY (ARRAY['statute','treaty','case_law','constitution','resolution'])
    )
    OR (
      official_title IS NOT NULL AND source_url IS NOT NULL AND adopted_year IS NOT NULL
      AND source_type = ANY (ARRAY['clinical_guideline'])
    )
    OR (
      official_title IS NOT NULL AND source_url IS NOT NULL AND adopted_year IS NOT NULL
      AND source_type = ANY (ARRAY['soft_law'])
    )
  );

COMMENT ON CONSTRAINT tag_sources_public_requires_citation ON public.tag_sources IS
  'A published citation must be complete for its kind: legal instruments need a jurisdiction, clinical guidance and expert restatements need a year. Provenance rows (wikipedia/wikidata/editorial/llm/manual) can never be published.';

-- ── Citations ──────────────────────────────────────────────────────────────
do $mig$
declare
  v_tag  uuid;
  v_n    int := 0;
begin
  -- Soft precondition: report an absent target and carry on. An exact-match premise
  -- is not protection — a concurrent pass can legitimately move a row between
  -- authoring and merge, and the abort then blocks `db push` for the whole repo.
  if not exists (select 1 from public.unified_tags where slug = 'yogyakarta-principles' and status = 'active') then
    raise notice 'soft law: yogyakarta-principles absent or not active, its citations no-op';
  end if;
  if not exists (select 1 from public.unified_tags where slug = 'universal-declaration-of-human-rights' and status = 'active') then
    raise notice 'soft law: universal-declaration-of-human-rights absent or not active, its citation no-ops';
  end if;

  -- ── The Yogyakarta Principles, both documents ────────────────────────────
  select id into v_tag from public.unified_tags
   where slug = 'yogyakarta-principles' and status = 'active';

  if v_tag is not null then
    -- Delete-then-insert: `tag_sources` carries NO unique index on
    -- (tag_id, source_url), so ON CONFLICT would match nothing and stack a second
    -- identical citation onto the rail card on every re-apply.
    delete from public.tag_sources
     where tag_id = v_tag and source_type = 'soft_law';

    insert into public.tag_sources
      (tag_id, source_type, source_url, official_title, adopted_year,
       instrument_status, claim_summary, fetched_at, verified_at, is_public)
    values
      (v_tag, 'soft_law',
       'https://yogyakartaprinciples.org/wp-content/uploads/2016/08/principles_en.pdf',
       'The Yogyakarta Principles: Principles on the application of international human rights law in relation to sexual orientation and gender identity',
       2006, null,
       'Adopted at an experts'' meeting in Yogyakarta, Indonesia in November 2006 and '
         || 'published in March 2007. Twenty-nine principles restating how existing '
         || 'international human rights law applies to sexual orientation and gender '
         || 'identity. Not a treaty and not binding on states; widely cited by courts, '
         || 'UN bodies and national legislatures.',
       now(), now(), true),
      (v_tag, 'soft_law',
       'https://yogyakartaprinciples.org/wp-content/uploads/2017/11/A5_yogyakartaWEB-2.pdf',
       'The Yogyakarta Principles plus 10: Additional Principles and State Obligations on the Application of International Human Rights Law in Relation to Sexual Orientation, Gender Identity, Gender Expression and Sex Characteristics',
       2017, null,
       'Adopted on 10 November 2017 in Geneva, following an experts'' meeting held '
         || '18-20 September 2017. Adds Principles 30 to 38, including the rights to '
         || 'state protection, legal recognition, bodily and mental integrity, and '
         || 'freedom from criminalisation. It COMPLEMENTS the 2006 Principles rather '
         || 'than replacing them, and extends their scope to gender expression and sex '
         || 'characteristics.',
       now(), now(), true);

    v_n := v_n + 2;

    -- The row now carries a complete public citation, which is the one readiness
    -- gate this file has evidence for. `ontology_review_status` and
    -- `localisation_review_status` are untouched, so the page stays `utility`.
    update public.unified_tags
       set source_review_status = 'complete'
     where id = v_tag and source_review_status <> 'complete';
  end if;

  -- ── The UDHR, on the tag that IS the instrument ──────────────────────────
  -- `resolution` is the CORRECT type here and is unchanged: the UDHR was proclaimed
  -- by General Assembly resolution 217 A, so the intergovernmental implication is
  -- true of it. This is the type the existing citation on `human-rights` already
  -- uses, and the values are deliberately consistent with it.
  select id into v_tag from public.unified_tags
   where slug = 'universal-declaration-of-human-rights' and status = 'active';

  if v_tag is not null then
    delete from public.tag_sources
     where tag_id = v_tag and source_type = 'resolution';

    insert into public.tag_sources
      (tag_id, source_type, source_url, official_title, jurisdiction, adopted_year,
       instrument_status, claim_summary, fetched_at, verified_at, is_public)
    values
      (v_tag, 'resolution',
       'https://www.un.org/en/about-us/universal-declaration-of-human-rights',
       'Universal Declaration of Human Rights',
       'INT', 1948, null,
       'Proclaimed by General Assembly resolution 217 A on 10 December 1948. A '
         || 'declaration, not a binding treaty. It names no sexual orientation or '
         || 'gender identity, which is the gap the Yogyakarta Principles exist to '
         || 'address.',
       now(), now(), true);

    v_n := v_n + 1;

    update public.unified_tags
       set source_review_status = 'complete'
     where id = v_tag and source_review_status <> 'complete';
  end if;

  raise notice 'soft law: % citation(s) attached', v_n;
end
$mig$;

-- Postconditions: re-assert the state this file exists to reach.
--
-- Counted POSITIVELY throughout. Counting rows in a BAD state returns zero for a
-- slug that has gone missing from the corpus entirely, which is exactly what the
-- softened preconditions above now let through.
do $verify$
declare
  v_bad int;
  v_txt text;
begin
  -- 1. The new type is publishable, which is the entire point of the CHECK change.
  select count(*) into v_bad from public.tag_sources
   where source_type = 'soft_law' and is_public;
  if v_bad <> 2 then
    raise exception 'verify 1: expected 2 published soft_law rows, found %', v_bad;
  end if;

  -- 2. Every published soft_law row is complete FOR ITS KIND, and carries no
  -- jurisdiction — the whole reason it is not a `resolution`.
  select count(*) into v_bad from public.tag_sources
   where source_type = 'soft_law' and is_public
     and official_title is not null and source_url is not null
     and adopted_year is not null and jurisdiction is null;
  if v_bad <> 2 then
    raise exception 'verify 2: expected 2 complete jurisdiction-free soft_law rows, found %', v_bad;
  end if;

  -- 3. NEITHER Yogyakarta document is marked as superseding the other. The 2017
  -- document's own title says it COMPLEMENTS the 2006 one, so a `superseded` status
  -- on either would be a false claim about what the reader is looking at.
  select count(*) into v_bad from public.tag_sources
   where source_type = 'soft_law' and instrument_status is not null;
  if v_bad <> 0 then
    raise exception 'verify 3: % soft_law row(s) carry an instrument_status', v_bad;
  end if;

  -- 4. The existing branches are UNCHANGED. A provenance row still cannot be
  -- published, and a soft_law row without a year still cannot either.
  begin
    insert into public.tag_sources (tag_id, source_type, source_url, official_title, is_public)
    select id, 'wikipedia', 'https://example.org', 'nope', true
      from public.unified_tags where slug = 'yogyakarta-principles' limit 1;
    raise exception 'verify 4a: a wikipedia row was publishable — the CHECK was loosened';
  exception
    when check_violation then null;  -- expected
  end;

  begin
    insert into public.tag_sources (tag_id, source_type, source_url, official_title, is_public)
    select id, 'soft_law', 'https://example.org', 'no year', true
      from public.unified_tags where slug = 'yogyakarta-principles' limit 1;
    raise exception 'verify 4b: a yearless soft_law row was publishable';
  exception
    when check_violation then null;  -- expected
  end;

  -- 5. THE DROPPED WIDENING. The 23 awareness handbooks stay unpublishable: every
  -- `editorial:%` row is non-public, and the CHECK refuses to publish one. Asserted
  -- so a later pass cannot quietly flip them onto a card that would misdescribe
  -- them.
  select count(*) into v_bad from public.tag_sources
   where source_type like 'editorial:%' and is_public;
  if v_bad <> 0 then
    raise exception 'verify 5: % editorial provenance row(s) are published', v_bad;
  end if;

  -- 6. This file PUBLISHES NO PAGE. Both target rows stay `utility` and deindexed,
  -- because ontology and localisation review are untouched — and the citation
  -- renders anyway, since the fetcher filters on `is_public` alone.
  select count(*) into v_bad from public.unified_tags
   where slug in ('yogyakarta-principles','universal-declaration-of-human-rights')
     and publication_role = 'utility' and not seo_indexable;
  if v_bad <> 2 then
    raise exception 'verify 6: expected both rows to stay utility and deindexed, found %', v_bad;
  end if;

  select string_agg(distinct ontology_review_status || '/' || localisation_review_status, ',')
    into v_txt from public.unified_tags
   where slug in ('yogyakarta-principles','universal-declaration-of-human-rights');
  if v_txt <> 'pending/pending' then
    raise exception 'verify 6b: review columns were written, expected pending/pending, found %', v_txt;
  end if;

  -- 7. The one gate this file DOES have evidence for was recorded on both rows.
  select count(*) into v_bad from public.unified_tags
   where slug in ('yogyakarta-principles','universal-declaration-of-human-rights')
     and source_review_status = 'complete';
  if v_bad <> 2 then
    raise exception 'verify 7: expected 2 rows at source_review_status complete, found %', v_bad;
  end if;

  -- 8. The pre-existing citation on `human-rights` SURVIVES. It is a different,
  -- legitimate claim (the UDHR as one of many instruments in the field), and a pass
  -- that moved it rather than adding a second would have satisfied 7 just as well.
  select count(*) into v_bad from public.tag_sources s
    join public.unified_tags t on t.id = s.tag_id
   where t.slug = 'human-rights' and s.is_public
     and s.source_type = 'resolution' and s.adopted_year = 1948;
  if v_bad <> 1 then
    raise exception 'verify 8: the UDHR citation on human-rights was disturbed, found %', v_bad;
  end if;

  -- 9. The legal and clinical corpora are untouched in count. A widening that
  -- quietly retyped an existing row would pass every check above.
  select count(*) into v_bad from public.tag_sources
   where is_public and source_type = any (array['statute','treaty','case_law','constitution','resolution']);
  if v_bad <> 19 then
    raise exception 'verify 9a: expected 19 published legal rows (18 + the new UDHR), found %', v_bad;
  end if;

  select count(*) into v_bad from public.tag_sources
   where is_public and source_type = 'clinical_guideline';
  if v_bad <> 36 then
    raise exception 'verify 9b: expected 36 published clinical rows, found %', v_bad;
  end if;
end
$verify$;
