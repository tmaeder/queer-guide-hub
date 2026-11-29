-- Awareness and anti-violence vocabulary: corrections to rows that already exist.
--
-- First of five, from 23 supplied source documents (German and English awareness
-- handbooks and Mindeststandards, the INCITE! community-accountability piece, the
-- Creative Interventions Toolkit, a Definitionsmacht critique, consent zines, the
-- Make UK trans glossary, German antiracism and intersectionality handbooks, a
-- Saxon nightlife zine). This file repairs EXISTING rows only; creations, citations
-- and the sentinel are later files.
--
-- ONE SOURCE WAS NOT READ and nothing here is attributed to it:
-- `learning good consent2.pdf` is a 2009 scan with no text layer, and both
-- stdin-piped OCR routes fail. It needs `ocrmypdf --force-ocr --sidecar out.txt
-- --output-type none <file> /dev/null`. Declared rather than quietly dropped, the
-- rule the UCSF pass set for an unverifiable source. `TransSelfDefense_DIGITAL.pdf`
-- is an image-only comics zine that had to be OCR'd, so the one sentence drawn from
-- it below is a position it argues, not a fact it reports.
--
-- WHAT WAS MEASURED, not inferred. Of this whole vocabulary exactly ONE row is
-- reachable by a crawler or by site search: `perpetrator`. Everything else is
-- `publication_role='utility'`, which `enforce_tag_publication_role()` sets when a
-- row fails any of six editorial-readiness conditions, and a utility row is
-- deindexed AND absent from `search_documents` (1,196 of 8,483 active tags are in
-- search at all). So no claim about "live in search" applies to any row but that
-- one. The harm here is the page a reader reaches by link, which is real but
-- narrower, and saying otherwise would overstate it.
--
-- ── `perpetrator` IS PUBLISHED BECAUSE IT IS MISFILED, AND THIS FILE UNPUBLISHES IT
--
-- Its PRIMARY and only category is `bdsm-power-exchange` (Dynamics & Roles) — the
-- BDSM power-exchange category — on a page whose `description` is the 23 characters
-- "Person who commits acts". That is the `pelvic-inflammatory-disease under
-- Fetishes` class running in the harmful direction: a page about someone who
-- committed violence, filed and rendered as a kink role.
--
-- The non-obvious part is WHY it is the published one. `tag_source_requirement()`
-- demands a source for `consent-negotiation`, `violence-hate`, `mental-health`,
-- `legal-rights`, `safer-sex`, `sexual-health`, `substances-harm-reduction`,
-- `trans-health`, `physical-reproductive`, `physical-digital-safety`,
-- `intersex-bodies` and for any `is_sensitive` row. `bdsm-power-exchange` is NOT in
-- that list. So the misfiling is exactly what left `source_required=false`, which is
-- the readiness condition the row would otherwise fail.
--
-- Filing it correctly under `violence-hate` therefore sets `source_required=true`,
-- and with `source_review_status='general_reference'` (not 'complete') the trigger
-- demotes the row to `utility` and removes it from search. That is the intended
-- outcome — a 23-character criminal-law definition should not be this platform's
-- indexed page on the subject — but it is a DELIBERATE CONSEQUENCE and is asserted
-- in postcondition 5 rather than discovered later. A category is not only a filing
-- fact here; it is an input to the publication gate, which means a filing repair
-- can publish or unpublish a page.
--
-- ── `survivor` DOES NOT EXIST, which is the finding of the whole pass
--
-- Measured: no tag and no alias. So the glossary names the person who caused harm
-- and not the person harmed. The row is created in the creations file, not here;
-- recorded in this header because it is why `perpetrator`'s prose is being
-- rewritten rather than merely refiled.
--
-- ── WHAT THE PROSE SAYS ABOUT `perpetrator`
--
-- Every anti-violence source in the set avoids the word. The Creative Interventions
-- Toolkit and the INCITE! piece say "person who caused harm"; the Definitionsmacht
-- critique uses `AggressorIn` and `Ausübende von Gewalt und Diskriminierung` and
-- refuses `Täter` outright. The entry names the contestation instead of asserting
-- the criminal-law framing as the only reading.
--
-- Its `long_description` is deliberately LEFT ALONE. It is the generic criminal-law
-- definition, which is one real sense of the English word and does not contradict
-- the new lead — the `ice-cream`/`tapas` rule, that generic-but-not-wrong is not a
-- defect. Under-reaching is the correct error.
--
-- ── `passing` LED WITH "End of life."
--
-- `short_description` was the DEATH sense (the row once carried Q4, "death"). Its
-- own `description` is a correct 493-character paragraph covering both trans and
-- racial passing, and `long_description` is empty — the signature of the 2026-08-29
-- wrong-entity repair, which nulled the body and the identifier and left the LEAD
-- LINE standing. This is the half-repaired class: a reviewer who spot-checked the
-- field that had already been fixed would have found nothing wrong.
--
-- Replaced, not retracted: the row is active and rendering, so a retraction leaves
-- a live page thinner where a replacement leaves it correct (the `darkroom` rule).
-- `description` is NOT touched — it is the evidence that justifies the repair.
-- Content-guarded on the exact wrong string, so a human who fixes it first keeps
-- their work.
--
-- ── `awareness` IS THIS PLATFORM'S OWN SCENE VOCABULARY AND CARRIED THE DICTIONARY SENSE
--
-- 38 uses, `Slang & Language`, `description` and `short_description` both "Raising
-- consciousness about an issue", `long_description` EMPTY. Meanwhile `awareness-team`
-- (0 uses, `Violence & Hate`) carries a correct 393-character body about exactly the
-- thing. So the corpus holds the right concept twice, in two categories, and gave
-- the high-usage row the generic reading.
--
-- This is the REVERSE-TRANSLATION case and the single most platform-relevant entry
-- in the set: an English word used in German with a meaning English does not have.
-- A reader seeing "Awareness-Team" on a Berlin club's site will not infer from
-- plain English that it means trained, visibly marked, paired on-site staff, a room
-- to withdraw to, and a complaints route that outlives the party. The sources
-- specify it operationally — teams of at least two, marked with vests or buttons,
-- sober and rested with no second job that shift, paid in commercial contexts, two
-- people for an event up to a few hundred and four to eight for a match up to
-- 40,000, shifts capped at six hours — and state that the aim is support, NOT
-- investigating or evaluating the incident, and that the team sits inside the
-- security concept rather than replacing security.
--
-- The staffing numbers are summarised rather than quoted, because they differ
-- between the three documents that give them and pinning one set would assert a
-- standard none of them claims on its own.
--
-- `awareness-team`'s `short_description` is NULL, so the page has no lead line at
-- all. Filling a NULL is not the LLM rewrite both auto-apply paths were retired for.
--
-- ── `microaggression` IS FLAGGED ADULT, AND THE FLAG IS NOT THE DEFECT
--
-- `is_adult` is DERIVED: `unified_tags_recompute_is_adult()` sets it true iff the
-- tag has ANY junction row in Sex & Kink / Practices & Play / Dynamics & Roles /
-- Fetishes / Gear / Kink Community & Scenes. This row has a stray SECOND junction in
-- `Fetishes`. Deleting that row is the repair; writing `is_adult` by hand would be
-- undone by the next junction change. The flag going false is asserted as a
-- CONSEQUENCE in postcondition 6.
--
-- ── CATEGORY WRITES ARE `category_id` ALONE, AND THAT NOW SUFFICES ON INSERT TOO
--
-- CLAUDE.md states that neither category trigger fires on INSERT and records a
-- 194-row junction gap. BOTH HALVES ARE STALE, measured here: both function bodies
-- branch on `tg_op = 'INSERT'`, and `AFTER INSERT OR UPDATE OF category_id` applies
-- its column list only to the UPDATE event, so the AFTER trigger fires on INSERT as
-- well. Live counts: 0 active rows with a `category_id` and no junction row, 0 with
-- no PRIMARY junction, 0 with no `category` text. The gap is closed.
--
-- The real remaining gap is different: 455 active rows carry NO `category_id` at
-- all, and `bystander-intervention` and `queerphobia` are two of them — they render
-- uncategorised on their own page. Setting `category_id` derives the text via the
-- BEFORE trigger and creates the primary junction via the AFTER one, which is why
-- every category change below writes that one column, and postcondition 4 then
-- asserts all THREE representations. That makes the check verify the triggers
-- rather than restate a hand-written row.
--
-- ── RELATIONS: THREE REJECTED OF FIVE CANDIDATES, AND THE TWO KEPT ARE ASSERTED
--
-- `tag_relations` carries TWO conflicting `relation_type` CHECKs —
-- ('related','broader','narrower','similar','distinct_from') and
-- ('broader','related','exact_match') — and both must pass, so the effective
-- vocabulary is their INTERSECTION: `broader` and `related` only. `narrower`,
-- `similar`, `distinct_from` and `exact_match` are all unreachable. Recorded because
-- it is invisible from either constraint alone; not repaired here.
--
-- A `broader` row at `auto` DISPLAYS (`get_tag_ontology` shows broader at
-- auto+approved), so these are live on the page. Each was read by hand, because the
-- measured precedent is that 17 of 21 such parents are correct — the taxonomic
-- parent usually survives a bad identifier, since it was chosen from the tag's real
-- category context rather than from the entity.
--
--   REJECTED `human-trafficking -> perpetrator`: a crime is not a kind of person.
--   REJECTED `code-of-conduct -> contract`: `contract`'s own description on this
--     platform is "the rules and structures of a BDSM relationship", so the edge
--     asserts a club's code of conduct is a kind of BDSM contract — the same
--     misfiling direction as `perpetrator` itself.
--   REJECTED `trauma -> mental-illness`: 66 uses. Trauma is an injury or its lasting
--     effect, not a diagnosable condition, and the row's own summary says so in as
--     many words ("the lasting effect of an overwhelming experience — not the event
--     itself"). Collapsing it into mental illness is the commonest error in this
--     area and carries real stigma on a mental-health page.
--
--   KEPT `rape-culture -> non-consensual`. It is a LEVEL error, not a wrong subject
--     — a social structure filed under an act — and the two sit in the same domain.
--     A rejected row is a TOMBSTONE (the UNIQUE key on source/target/relation_type
--     is what stops re-proposal), so rejecting it would block a future correct
--     re-proposal in that domain forever. Under-reaching is the correct error.
--   KEPT `restorative-justice -> mediation`. The sources do distinguish them —
--     mediation presumes symmetrical parties, which is the whole objection — but
--     that is an argument for better prose, not for a tombstone.
--
-- Both kept edges are asserted to SURVIVE in postcondition 7b. A sweep that
-- rejected everything in sight would satisfy 7a alone, which is the mirror-image
-- failure.
--
-- Two `related` edges are ADDED, for the two pairs that hold one concept and had no
-- edge between them at all: `awareness` <-> `awareness-team` and
-- `safe-space` <-> `safer-space`. `related` displays at APPROVED only, so an `auto`
-- row would be stored and never rendered.
--
-- ── `safe-space` vs `safer-space`: NOT A MERGE
--
-- Every awareness document in the set is explicit that "safer" replaced "safe"
-- because absolute safety cannot be promised; one handbook goes further and
-- proposes `brave space` on the ground that "there is no such thing as a safe
-- space". `safer-space`'s body already says this and is LEFT ALONE — nulling a
-- correct body is the exact mirror of leaving a wrong one, which is why
-- postcondition 10 asserts it survives. `safe-space`'s `description` was
-- "Environment free from harassment" — the absolute claim the sources refuse — and
-- is replaced. They are NOT merged: `safe-space` has 12 uses against 0, and the
-- distinction between them is content, not duplication.
--
-- ── NOT DONE HERE, each for a stated reason
--
--   `perpetrator`'s `long_description` — generic but not wrong (above).
--   `trauma`'s `description` ("A distressing event or experience") contradicts its
--     own summary ("not the event itself"). Both are defensible English usages of
--     the word, so the row is thin rather than wrong; only the parent is fixed.
--   `contract`'s `description` (BDSM) and `short_description` (contract law)
--     disagree, and it is filed `Laws & Legal Rights`. A real half-repaired row,
--     outside this pass's subject.
--   `discrimination` is merged into `news-discrimination` — a facet clone beat the
--     concept name. That is the news-taxonomy decision, not a prose repair.
--   `ontology_review_status` and `localisation_review_status` are NOT written by any
--     file in this pass. They are `pending` on 322 of the 367-row safety cohort and
--     are what actually blocks publication; setting them from a migration asserts a
--     human review that did not happen.
--
-- Dry-run on prod in a transaction forced to roll back before merge: all ten
-- postconditions passed, and the rollback was confirmed by re-reading four rows.
-- The dry run is also what caught the one real defect in this file — a declared
-- `rec record` was originally named `r`, which SHADOWS the `r` table alias in the
-- relations UPDATE and resolves to the unassigned record (42703). That is the third
-- recorded instance of that trap in this repo; reading the statement does not show
-- it.

set local statement_timeout = '600s';

select set_config('app.actor', 'migration:99991791551558_awareness_antiviolence_corrections', true);

do $mig$
declare
  v_cat_violence  uuid;
  v_cat_safety    uuid;
  v_cat_support   uuid;
  v_cat_fetishes  uuid;
  v_missing       text[] := '{}';
  rec             record;  -- NOT `r`: that shadows the `r` table alias below.
begin
  -- A category slug that does not exist is a typo in THIS file, not corpus drift,
  -- and no later state repairs it: hard.
  for rec in select c from (values
    ('violence-hate'),('safety-consent'),('support-services'),('fetishes-interests')
  ) as t(c)
  loop
    if not exists (select 1 from public.tag_categories where slug = rec.c) then
      raise exception 'awareness corrections: category slug % does not exist', rec.c;
    end if;
  end loop;

  select id into v_cat_violence from public.tag_categories where slug = 'violence-hate';
  select id into v_cat_safety   from public.tag_categories where slug = 'safety-consent';
  select id into v_cat_support  from public.tag_categories where slug = 'support-services';
  select id into v_cat_fetishes from public.tag_categories where slug = 'fetishes-interests';

  -- Soft precondition: report every target that is absent or not active, then carry
  -- on. An exact-match premise is not protection — a concurrent pass can legitimately
  -- move a row between authoring and merge, and the abort then blocks `db push` for
  -- the whole repo rather than failing this one change.
  select coalesce(array_agg(s), '{}') into v_missing from (
    select s from (values
      ('passing'),('perpetrator'),('microaggression'),('awareness'),('awareness-team'),
      ('ally'),('allyship'),('mutual-aid'),('rape-culture'),('bystander-intervention'),
      ('queerphobia'),('safe-space'),('safer-space')
    ) as v(s)
    where not exists (select 1 from public.unified_tags t where t.slug = v.s and t.status = 'active')
  ) d;
  if array_length(v_missing, 1) > 0 then
    raise notice 'awareness corrections: % target(s) absent or not active, their statements no-op: %',
      array_length(v_missing, 1), array_to_string(v_missing, ', ');
  end if;

  -- ── passing: the lead line was the death sense ────────────────────────────
  update public.unified_tags set
    short_description = 'Being read as the gender you are, or as a group you are not.'
   where slug = 'passing'
     and btrim(coalesce(short_description, '')) = 'End of life';

  -- ── perpetrator: name the contestation, and refile out of the BDSM category ──
  update public.unified_tags set
    description = 'The person who caused harm. Anti-violence organising largely avoids this word, '
               || 'preferring "the person who caused harm" or "the person who acted", because '
               || '"perpetrator" fixes someone in a role and imports criminal-law framing that '
               || 'community accountability deliberately works outside of.'
   where slug = 'perpetrator'
     and btrim(coalesce(description, '')) = 'Person who commits acts';

  -- category_id ALONE: the BEFORE trigger derives `category`, the AFTER trigger
  -- moves the primary junction. This is also the statement that demotes the row to
  -- `utility` and takes it out of search.
  update public.unified_tags set category_id = v_cat_violence
   where slug = 'perpetrator' and category_id is distinct from v_cat_violence;

  -- ── microaggression: delete the stray Fetishes junction; is_adult follows ──
  delete from public.tag_category_assignments a
   using public.unified_tags t
   where a.tag_id = t.id and t.slug = 'microaggression'
     and a.category_id = v_cat_fetishes
     and a.is_primary = false;

  -- ── awareness: the event sense, which the corpus already holds next door ──
  update public.unified_tags set
    description = 'In German-speaking nightlife, awareness is the structure a party, club or '
               || 'festival puts in place to deal with discrimination and sexualised violence: '
               || 'trained people on site who can be identified, somewhere to withdraw to, and a '
               || 'route to raise something afterwards. The English word is used in German with '
               || 'this specific meaning, which plain English "awareness" does not carry.',
    short_description = 'The support structure at an event for people who experience violence or discrimination.',
    long_description =
         'An awareness structure is not a mood or a policy line but a set of arrangements. The '
      || 'published minimum standards in German-speaking scenes specify them closely: teams work '
      || 'in pairs or larger, are visibly marked with vests or buttons, stay sober and rested, '
      || 'carry no second job during the shift, and are paid where the event is commercial. '
      || 'Staffing scales with the crowd, and shifts are capped, commonly at six hours.'
      || E'\n\n'
      || 'The aim is support, not adjudication. The team does not investigate what happened or '
      || 'decide whether it counts; it takes the account of the person affected and asks what '
      || 'they want to happen next, and acts only with their agreement. That principle is '
      || 'published in advance rather than improvised per incident.'
      || E'\n\n'
      || 'Awareness sits inside an event''s safety arrangements rather than replacing security: '
      || 'the sources are consistent that enforcement is not the team''s job and that their own '
      || 'safety comes first. Who may actually exclude someone from the premises differs between '
      || 'venues, and is one of the things worth knowing before you need it.'
   where slug = 'awareness'
     and btrim(coalesce(description, '')) = 'Raising consciousness about issues';

  update public.unified_tags set category_id = v_cat_safety
   where slug = 'awareness' and category_id is distinct from v_cat_safety;

  -- ── awareness-team: fill the NULL lead line ───────────────────────────────
  update public.unified_tags set
    short_description = 'Named, trained people at an event you can go to after a boundary violation.'
   where slug = 'awareness-team'
     and nullif(btrim(coalesce(short_description, '')), '') is null;

  -- ── ally: the surviving generic sense in `description` ────────────────────
  update public.unified_tags set
    description = 'Someone who is not part of a marginalised group but acts in support of it. '
               || 'The word describes conduct, not identity.'
   where slug = 'ally'
     and btrim(coalesce(description, '')) = 'An ally is a member of an alliance.';

  update public.unified_tags set category_id = v_cat_support
   where slug = 'ally' and category_id is distinct from v_cat_support;

  -- ── allyship: the term is contested, and one source in this set is sharp ──
  -- APPENDED, not rewritten: the existing body is accurate and stays byte-identical
  -- ahead of the new paragraph. Guarded on the new text so a re-apply is a no-op.
  update public.unified_tags set
    long_description = long_description || E'\n\n'
      || 'The word is contested from inside the communities it refers to. A trans self-defence '
      || 'zine in circulation argues that bystanders and crowds, including crowds of queer '
      || 'people, mostly do not intervene for trans women, and that allies are therefore worth '
      || 'treating as a deterrent rather than as people who will step in. Other handbooks in the '
      || 'same tradition treat allyship as a practice to be built deliberately. Both positions '
      || 'are about the same observation: the word describes an intention, and only conduct '
      || 'settles it.'
   where slug = 'allyship'
     and nullif(btrim(coalesce(long_description, '')), '') is not null
     and long_description not like '%contested from inside the communities%';

  -- ── mis-filings whose prose is already correct: category only ─────────────
  update public.unified_tags set category_id = v_cat_support
   where slug = 'mutual-aid' and category_id is distinct from v_cat_support;

  update public.unified_tags set category_id = v_cat_violence
   where slug = 'rape-culture' and category_id is distinct from v_cat_violence;

  -- ── two rows with no category at all (2 of the live 455) ──────────────────
  update public.unified_tags set category_id = v_cat_safety
   where slug = 'bystander-intervention' and category_id is null;

  update public.unified_tags set category_id = v_cat_violence
   where slug = 'queerphobia' and category_id is null;

  -- ── safe-space: replace the absolute claim the sources refuse ─────────────
  update public.unified_tags set
    description = 'A space organised so that harassment and bias are not tolerated. Much of the '
               || 'scene now says "safer space" instead, because no organiser can promise the '
               || 'absolute version.'
   where slug = 'safe-space'
     and btrim(coalesce(description, '')) = 'Environment free from harassment';

  -- ── relations: three tombstones, two new edges ────────────────────────────
  update public.tag_relations tr set review_status = 'rejected'
   from public.unified_tags s, public.unified_tags t
   where tr.source_tag_id = s.id and tr.target_tag_id = t.id
     and tr.relation_type = 'broader'
     and tr.review_status <> 'rejected'
     and (s.slug, t.slug) in (
       ('human-trafficking', 'perpetrator'),
       ('code-of-conduct',   'contract'),
       ('trauma',            'mental-illness')
     );

  insert into public.tag_relations (source_tag_id, target_tag_id, relation_type, review_status)
  select s.id, t.id, 'related', 'approved'
    from (values ('awareness','awareness-team'), ('safe-space','safer-space')) as v(a, b)
    join public.unified_tags s on s.slug = v.a and s.status = 'active'
    join public.unified_tags t on t.slug = v.b and t.status = 'active'
  on conflict (source_tag_id, target_tag_id, relation_type)
    do update set review_status = 'approved';

  -- ── provenance ────────────────────────────────────────────────────────────
  -- `is_public` stays false. These documents are not a publishable source type
  -- until the policy-widening file lands, and an `editorial:%` row may never be
  -- flipped public by `tag_sources_public_requires_citation` regardless.
  -- Delete-then-insert, because `tag_sources` carries no unique index on
  -- (tag_id, source_url) and ON CONFLICT would match nothing and stack a duplicate
  -- onto the rail card on every re-apply.
  delete from public.tag_sources s
   using public.unified_tags t
   where s.tag_id = t.id
     and s.source_type = 'editorial:general-knowledge'
     and s.claim_summary like 'Awareness and anti-violence source comparison%'
     and t.slug in ('passing','perpetrator','awareness','awareness-team','ally','allyship','safe-space');

  insert into public.tag_sources (tag_id, source_type, claim_summary, is_public)
  select t.id, 'editorial:general-knowledge',
         'Awareness and anti-violence source comparison, 23 supplied documents. Corrected '
      || 'against published awareness minimum standards and anti-violence handbooks from '
      || 'German-speaking scenes plus English community-accountability literature. '
      || 'Left unpublished.',
         false
    from public.unified_tags t
   where t.slug in ('passing','perpetrator','awareness','awareness-team','ally','allyship','safe-space')
     and t.status = 'active';

  raise notice 'awareness corrections: applied';
end
$mig$;

-- Postconditions: re-assert the state this file exists to reach.
--
-- Counted POSITIVELY throughout. The obvious form — count the rows in a bad state —
-- returns zero for a slug that has gone missing from the corpus entirely, which is
-- exactly what the softened precondition above now lets through.
do $verify$
declare
  v_bad int;
  v_txt text;
begin
  -- 1. No row in the touched set still carries the text this file removes.
  select count(*) into v_bad from public.unified_tags
   where (slug = 'passing'     and btrim(coalesce(short_description, '')) = 'End of life')
      or (slug = 'perpetrator' and btrim(coalesce(description, ''))       = 'Person who commits acts')
      or (slug = 'awareness'   and btrim(coalesce(description, ''))       = 'Raising consciousness about issues')
      or (slug = 'ally'        and btrim(coalesce(description, ''))       = 'An ally is a member of an alliance.')
      or (slug = 'safe-space'  and btrim(coalesce(description, ''))       = 'Environment free from harassment');
  if v_bad <> 0 then
    raise exception 'verify 1: % row(s) still carry the replaced text', v_bad;
  end if;

  -- 2. All five rewritten rows reached a usable state. `tag_has_prose` is CALLED
  -- rather than restated: it is an OR (description or short_description), and a
  -- hand-rolled "both present" form would fail on rows that legitimately have one.
  select count(*) into v_bad from public.unified_tags
   where slug in ('passing','perpetrator','awareness','ally','safe-space')
     and status = 'active'
     and public.tag_has_prose(description, short_description);
  if v_bad <> 5 then
    raise exception 'verify 2: expected 5 rewritten rows with usable prose, found %', v_bad;
  end if;

  -- 3. `awareness` gained the body it never had, and `awareness-team` a lead line.
  select count(*) into v_bad from public.unified_tags
   where (slug = 'awareness'      and coalesce(long_description, '')  <> '')
      or (slug = 'awareness-team' and coalesce(short_description, '') <> '');
  if v_bad <> 2 then
    raise exception 'verify 3: expected awareness to have a body and awareness-team a summary, found %', v_bad;
  end if;

  -- 4. Every category change landed in ALL THREE representations. The page renders
  -- the junction, site search renders the text, and `category_id` is the lever —
  -- asserting the lever alone would pass while the page stayed where it was.
  select count(*) into v_bad from (
    select t.slug from public.unified_tags t
      join public.tag_categories c on c.id = t.category_id
      join public.tag_category_assignments a
        on a.tag_id = t.id and a.category_id = c.id and a.is_primary
     where (t.slug, c.slug) in (
             ('perpetrator',            'violence-hate'),
             ('rape-culture',           'violence-hate'),
             ('queerphobia',            'violence-hate'),
             ('awareness',              'safety-consent'),
             ('bystander-intervention', 'safety-consent'),
             ('ally',                   'support-services'),
             ('mutual-aid',             'support-services')
           )
       and t.category = c.name
  ) d;
  if v_bad <> 7 then
    raise exception 'verify 4: expected 7 rows filed in all three representations, found %', v_bad;
  end if;

  -- 5. THE DELIBERATE CONSEQUENCE. Filing `perpetrator` under a source-required
  -- category demotes it out of `article`, which deindexes it and removes it from
  -- search. Asserted so the trade is checked here rather than noticed in production.
  select publication_role into v_txt from public.unified_tags where slug = 'perpetrator';
  if v_txt <> 'utility' then
    raise exception 'verify 5a: perpetrator should have been demoted to utility, is %', v_txt;
  end if;
  select count(*) into v_bad from public.unified_tags
   where slug = 'perpetrator' and source_required and not seo_indexable;
  if v_bad <> 1 then
    raise exception 'verify 5b: perpetrator should be source-required and deindexed';
  end if;

  -- 6. `is_adult` fell as a CONSEQUENCE of the junction delete, not because it was
  -- written. If it is still true the stray row survived.
  select count(*) into v_bad from public.unified_tags
   where slug = 'microaggression' and not is_adult;
  if v_bad <> 1 then
    raise exception 'verify 6a: microaggression is still flagged adult — the stray junction survived';
  end if;
  select count(*) into v_bad from public.tag_category_assignments a
    join public.unified_tags t on t.id = a.tag_id
    join public.tag_categories c on c.id = a.category_id
   where t.slug = 'microaggression' and c.slug = 'fetishes-interests';
  if v_bad <> 0 then
    raise exception 'verify 6b: the Fetishes junction on microaggression still exists';
  end if;

  -- 7. Three tombstones, and the two KEPT edges must SURVIVE. A sweep that rejected
  -- everything in sight would satisfy 7a alone.
  select count(*) into v_bad from public.tag_relations tr
    join public.unified_tags s on s.id = tr.source_tag_id
    join public.unified_tags t on t.id = tr.target_tag_id
   where tr.relation_type = 'broader' and tr.review_status = 'rejected'
     and (s.slug, t.slug) in (
       ('human-trafficking','perpetrator'), ('code-of-conduct','contract'), ('trauma','mental-illness'));
  if v_bad <> 3 then
    raise exception 'verify 7a: expected 3 rejected broader edges, found %', v_bad;
  end if;

  select count(*) into v_bad from public.tag_relations tr
    join public.unified_tags s on s.id = tr.source_tag_id
    join public.unified_tags t on t.id = tr.target_tag_id
   where tr.relation_type = 'broader' and tr.review_status <> 'rejected'
     and (s.slug, t.slug) in (('rape-culture','non-consensual'), ('restorative-justice','mediation'));
  if v_bad <> 2 then
    raise exception 'verify 7b: the two deliberately kept broader edges were rejected too, % intact', v_bad;
  end if;

  -- 8. Both new edges exist and are APPROVED. `related` displays at approved only,
  -- so an `auto` row would be stored and never rendered.
  select count(*) into v_bad from public.tag_relations tr
    join public.unified_tags s on s.id = tr.source_tag_id
    join public.unified_tags t on t.id = tr.target_tag_id
   where tr.relation_type = 'related' and tr.review_status = 'approved'
     and (s.slug, t.slug) in (('awareness','awareness-team'), ('safe-space','safer-space'));
  if v_bad <> 2 then
    raise exception 'verify 8: expected 2 approved related edges, found %', v_bad;
  end if;

  -- 9. Nothing here published anything. Every touched row stays deindexed.
  select count(*) into v_bad from public.unified_tags
   where slug in ('passing','perpetrator','microaggression','awareness','awareness-team',
                  'ally','allyship','mutual-aid','rape-culture','bystander-intervention',
                  'queerphobia','safe-space','safer-space')
     and seo_indexable;
  if v_bad <> 0 then
    raise exception 'verify 9: % touched row(s) are indexable — this file publishes nothing', v_bad;
  end if;

  -- 10. `safer-space` keeps its body. It already says what the sources say, and
  -- nulling a correct body is the exact mirror of leaving a wrong one.
  select count(*) into v_bad from public.unified_tags
   where slug = 'safer-space'
     and coalesce(long_description, '') like '%absolute safety may not be possible%';
  if v_bad <> 1 then
    raise exception 'verify 10: safer-space lost the body that already stated the distinction';
  end if;
end
$verify$;
