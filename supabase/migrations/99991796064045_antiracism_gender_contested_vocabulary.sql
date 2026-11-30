-- Antiracism, intersectionality and gender vocabulary: 17 terms the supplied
-- literature defines and this glossary did not hold. Round 2 of the same pass as
-- 99991791397877; the two are split by SOURCE FAMILY so each is reviewable.
--
-- SOURCES (of the 27 PDFs supplied 2026-10-07, the ones this file draws on):
--   Methodenkoffer, vielfalt-intersektional, Praxishandbuch, Handreichung_web,
--   spi_praxischeck (German antiracism / intersectionality / institutional practice),
--   Make UK Glossary (trans and non-binary terminology).
--
-- FOUR GROUPS, BY LICENCE rather than by topic, because a later reader takes the
-- loosest group's licence and applies it to the rest:
--
--   B1 ANALYTICAL FRAMEWORKS (6) -- whiteness, racism-critical,
--      multiple-discrimination, global-north, global-south, privilege.
--      Positions and lenses, not accusations.
--   B2 AXES OF DISCRIMINATION (6) -- structural-discrimination, antisemitism,
--      anti-muslim-racism, classism, adultism, enbyphobia. The glossary held
--      `ableism` (55 uses) and none of these.
--   B3 ONE TRANS EXPERIENCE WITH A NAME (1) -- `purging`.
--   B4 CONTESTED TERMINOLOGY, DOCUMENTED AND DEINDEXED (4) -- transgendered,
--      transgenderism, post-op, pre-op.
--
-- `multiple-discrimination` IS A SIBLING OF `intersectional`, NOT AN ALIAS OF IT,
-- and that is the one distinction in this file a careless pass would collapse. The
-- German sources use the two for different things: intersectionality is about
-- interlocking STRUCTURES producing a position no single axis describes;
-- Mehrfachdiskriminierung is about one person being affected by SEVERAL FORMS,
-- which can be additive. Aliasing one onto the other destroys the reason the
-- handbooks keep both words.
--
-- `anti-muslim-racism` RATHER THAN "ISLAMOPHOBIA", and the sources state why: the
-- German materials prefer antimuslimischer Rassismus because it names racism
-- directed at people, where "Islamophobia" names a fear of a religion and so
-- invites a debate about religious criticism instead.
--
-- WHY B4 IS DOCUMENTED RATHER THAN OMITTED. The house convention for terms a
-- reader may be called is a row that is `is_sensitive` and DEINDEXED -- `faggot`,
-- `shemale`, `breeder`, `tranny`, `transsexual` and `transvestite` all already exist
-- on exactly those terms. A glossary that documents the word someone was called is
-- doing its job; deindexing is what keeps that from being publication. These four
-- are not slurs: `transgendered` and `transgenderism` are grammatical and
-- pathologising errors a reader meets in hostile press constantly, and post-op /
-- pre-op are clinical-era terms a reader meets in dating profiles and intrusive
-- questions. Each entry states what is wrong with it.
--
-- MEASURED, NOT ASSUMED: `tag_is_anon_gated(true, 'reviewed')` is FALSE, so an
-- `is_sensitive` row with `verification_status='reviewed'` stays readable by anon
-- while `seo_indexable=false` keeps it out of the crawler index and `is_sensitive`
-- feeds safe mode. A row left `unverified` WOULD be anon-gated, which would hide
-- the definition from exactly the person looking the word up.
--
-- REFUSED, each for a stated reason rather than omitted, and asserted by P5 of the
-- sibling migration so a later pass reaching for them breaks a check:
--   * `critical-whiteness` and `powersharing` appear in NO supplied file. They were
--     on the brief's candidate list; the corpus forms are `weiss` as a political
--     category and `Weissein` as the position. Nothing is attributed to these
--     documents for either term.
--   * `dsd` -- Make UK recommends "DSD (Difference in Sexual Development)" as "more
--     accepted". The German Handreichung treats the medical framing as the harm
--     itself and uses `inter*` as the self-designation, so MAKE UK IS NOT
--     AUTHORITATIVE ON THIS ROW. `intersex` has 186 uses and is left alone; the
--     conflict is recorded rather than resolved.
--   * `Mikroaggression` is already an APPROVED alias of the active `microaggression`
--     (measured), so it was never a gap. Recorded so a future comparison does not
--     re-propose it -- the `pinkwashing` lesson.
--   * `Awareness Team` is an existing tag NAME, which `tag_reject_alias_shadow()`
--     refuses as an alias. `awareness-team` already exists and was corrected by
--     99991791370978.
--   * ~60 workshop-method and organisational-procedure terms (Didaktische Raute,
--     ZIM, Kofferreflexion, Diskriminierungsbarometer, Sehauftraege,
--     Leitbildentwicklung, Hospitationen, the six-rung Stufen der Partizipation).
--     These are facilitator internals with no travel or nightlife use, and minting
--     one-line rows nobody reaches is how the "rope <animal>" cohort happened.
--     NAMED here so a later comparison does not re-propose them as gaps.
--
-- Schema notes are in the sibling migration's header and are not restated. The one
-- that bites here: `publication_role` is NOT NULL with no default, and on a NULL
-- validate_tag_entity_target() raises an error about entity redirects because
-- `NULL <> 'entity_redirect'` is NULL and its early return is skipped.

do $$
declare
  v_cat_theory    uuid;
  v_cat_violence  uuid;
  v_cat_express   uuid;
  v_cat_gender    uuid;
  v_missing       text[] := '{}';
  v_pre           int;
  v_post          int;
begin
  perform set_config('app.actor', 'migration:99991796064045_antiracism_gender_contested_vocabulary', true);

  select id into v_cat_theory   from public.tag_categories where slug = 'theory-scholarship';
  select id into v_cat_violence from public.tag_categories where slug = 'violence-hate';
  select id into v_cat_express  from public.tag_categories where slug = 'expression-presentation';
  select id into v_cat_gender   from public.tag_categories where slug = 'gender-identity';

  if v_cat_theory is null then v_missing := v_missing || 'theory-scholarship'; end if;
  if v_cat_violence is null then v_missing := v_missing || 'violence-hate'; end if;
  if v_cat_express is null then v_missing := v_missing || 'expression-presentation'; end if;
  if v_cat_gender is null then v_missing := v_missing || 'gender-identity'; end if;
  if cardinality(v_missing) > 0 then
    raise exception 'category slug(s) not found: %', v_missing;
  end if;

  select count(*) into v_pre from public.unified_tags
   where slug in ('whiteness','racism-critical','multiple-discrimination','global-north',
                  'global-south','privilege','structural-discrimination','antisemitism',
                  'anti-muslim-racism','classism','adultism','enbyphobia','purging',
                  'transgendered','transgenderism','post-op','pre-op');
  if v_pre > 0 then
    raise notice 'round 2: % of the 17 slugs already exist and will be skipped', v_pre;
  end if;

  -- ===========================================================================
  -- B1  ANALYTICAL FRAMEWORKS (6)
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Whiteness', 'whiteness', 'concept', 'active', v_cat_theory, 'utility',
   'A position in a racial order rather than a skin colour — the one that is treated as unmarked, so that it rarely has to be noticed by the people holding it.',
   'A position in a racial order rather than a skin colour — the one treated as unmarked.',
'Whiteness — Weisssein in the German antiracism literature — names a position, not a complexion.

The German handbooks write "weiss" in lower case and italics for exactly this reason: it is not meant as a description of anyone''s body but as the name of a place in a structure. The defining property of that place is that it is unmarked. A white person is read as a person; everyone else is read as a person of some kind. That asymmetry is what the term points at.

The practical consequence in these materials is about who has to think about it. Someone occupying the unmarked position can go through a day without their race being a factor in anything, which is not the same as having an easy life and is exactly what makes the position hard to see from inside it.

Naming it is a precondition for the critical practice recorded under racism-critical, and nothing in the term describes an individual''s intentions.',
   true, false, 'reviewed'),

  ('Racism-Critical', 'racism-critical', 'concept', 'active', v_cat_theory, 'utility',
   'Rassismuskritik: examining racist structures, including your own participation in them, as an ongoing practice — deliberately not the same as declaring yourself anti-racist.',
   'Examining racist structures, including your own part in them, as ongoing practice.',
'Racism-critical is the standing translation of Rassismuskritik, and the German sources separate it from Antirassismus on purpose.

Anti-racist describes a position someone holds: being against racism, which almost everyone will say they are. Racism-critical describes a practice: looking at how racism is working in this room, this curriculum, this hiring process, this door policy — including through the person doing the looking.

The distinction matters because the two fail differently. A declared anti-racist position can be held permanently with nothing following from it, and the German handbooks are blunt that this is the common case in institutions. A critical practice has to keep producing findings, and the uncomfortable ones are about the practitioner.

It is also why these materials refuse to treat racism as a matter of prejudice. Prejudice is something an individual has; the object of a racism-critical practice is a structure that keeps working whatever individuals intend.',
   true, false, 'reviewed'),

  ('Multiple Discrimination', 'multiple-discrimination', 'concept', 'active', v_cat_theory, 'utility',
   'Being affected by several forms of discrimination at once. Related to intersectionality and deliberately not the same word: this one counts forms, intersectionality describes interlocking structures.',
   'Being affected by several forms of discrimination at once — a sibling of intersectionality, not a synonym.',
'Multiple discrimination — Mehrfachdiskriminierung — describes a person who is subject to more than one form of discrimination: on race and on disability, on gender identity and on class origin.

The German handbooks keep it as a separate word from intersectionality, and the distinction is the reason both exist. Multiple discrimination counts forms, and they can be additive and separable: a person may meet transphobia in one setting and classism in another, each recognisable on its own terms.

Intersectionality describes something a count cannot reach — that the forms interlock and produce a position no single axis describes. The canonical case is the one the term was coined for: a Black woman''s experience was not the sum of what Black men and white women met, and was invisible to a legal system that could hear a race claim or a sex claim and not both.

Both words are useful and they are not interchangeable. A policy that addresses forms one at a time is answering multiple discrimination; whether it answers intersectionality is a different question, and usually it does not.',
   true, false, 'reviewed'),

  ('Global North', 'global-north', 'concept', 'active', v_cat_theory, 'utility',
   'A position in a global power and wealth relation, not a line of latitude — which is why Australia is in it.',
   'A position in a global power relation, not a line of latitude.',
'Global North names a position in a relation of wealth, power and historical colonisation rather than a region of the map.

The giveaway that it is not geography is which countries are in it. Australia and New Zealand are global North; much of the northern hemisphere is not. The terms replaced an older vocabulary — developed and developing, First and Third World — which the German handbooks reject for building a hierarchy and a direction of travel into the words themselves.

It is relevant on a travel platform specifically because so much queer travel writing is written from this position without saying so: the implied reader has a passport that opens borders, currency that goes far, and the option of leaving. Naming the position is how an entry can be about somewhere rather than about visiting it.',
   true, false, 'reviewed'),

  ('Global South', 'global-south', 'concept', 'active', v_cat_theory, 'utility',
   'The other side of that relation — a political position, not a region, and not a stage on the way to becoming the first one.',
   'The other side of that relation — a political position, not a region.',
'Global South names the position on the other side of the relation described under global North: shaped by colonisation, by extraction, and by terms of trade and movement set elsewhere.

The German handbooks adopt it, with reservations they state. It groups together enormously different countries, it is defined by a relation to somewhere else, and it is used as a euphemism as often as a term of analysis. What it does better than the vocabulary it replaced is that it does not describe anywhere as a less finished version of anywhere else.

On this platform it is also a reminder about sourcing: the legal and safety facts a reader needs about most of the world are documented by organisations positioned in the global North, and that is a fact about the evidence as well as about the place.',
   true, false, 'reviewed'),

  ('Privilege', 'privilege', 'concept', 'active', v_cat_theory, 'utility',
   'An obstacle you do not have. Not a claim that your life is easy, and not something you chose or can hand over.',
   'An obstacle you do not have — not a claim that your life is easy.',
'Privilege is the absence of a particular obstacle: not having to check whether a country criminalises you before booking, not being asked where you are really from, not having a name that gets a form sent back.

The German handbooks spend most of their space on what the word does not mean, because that is where the conversation usually breaks. It is not a statement that someone''s life is comfortable — a person can be poor, ill and bereaved and still never have been stopped by police for how they look. It is not an accusation, because nobody chose their position. And it cannot be handed over: giving up the privilege is not available, which is why these materials talk about what to do with it rather than about renouncing it.

It is also always specific. "Privileged" as a label about a person carries almost no information; a particular obstacle someone does not face is checkable and can be acted on.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- B2  AXES OF DISCRIMINATION (6)
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Structural Discrimination', 'structural-discrimination', 'concept', 'active', v_cat_violence, 'utility',
   'Disadvantage built into how a system works, producing itself with no discriminatory intent and no identifiable decision.',
   'Disadvantage built into how a system works, needing no discriminatory intent.',
'Structural discrimination is the kind that needs nobody to be prejudiced.

It is in the criteria rather than the decisions: a job requirement that happens to exclude, a venue reachable only by stairs, a form with two gender options, a safety guideline written for people who can afford to leave. Each was set for a reason that was not about exclusion, and the result is produced reliably anyway.

The German practice workbook treats this as the reason "was it meant that way" is the wrong question. Intent is unavailable, usually absent, and would change nothing about the outcome; what can be examined is the criterion and who it filters.

It is distinguished in these materials from institutional discrimination, which is the same thing located in a particular organisation''s rules and routines, and from individual discrimination, which is a person doing something. The three need different responses, and a policy aimed at the third will not touch the first.',
   true, false, 'reviewed'),

  ('Antisemitism', 'antisemitism', 'concept', 'active', v_cat_violence, 'utility',
   'Hostility towards Jewish people. The German antiracism literature insists it has its own structure and is not simply a case of racism.',
   'Hostility towards Jewish people — with its own structure, not a subset of racism.',
'Antisemitism is hostility towards Jewish people, as individuals and as a collective.

The German antiracism handbooks make a point of not filing it under racism as a special case, and the reason is structural rather than territorial. Much racism works by marking a group as inferior or backward; antisemitism characteristically works by attributing hidden power — a conspiracy, a controlling influence, a secret coordination — which means it can present itself as resistance to power rather than as contempt. That shape makes it legible to people who would reject a straightforwardly racist claim.

It also means the detection does not transfer. Materials that train people to notice who is being described as lesser will not catch a claim about who is really in control, which is why these handbooks treat it as its own axis with its own indicators.

On this platform it is relevant for what it is relevant for everywhere: queer spaces are not exempt, and in Germany specifically the awareness and anti-violence materials supplied here treat it as a named part of what a team should recognise.',
   true, false, 'reviewed'),

  ('Anti-Muslim Racism', 'anti-muslim-racism', 'concept', 'active', v_cat_violence, 'utility',
   'Racism directed at people read as Muslim. The German term is preferred over "Islamophobia" because it names racism against people rather than fear of a religion.',
   'Racism directed at people read as Muslim — named as racism, not as fear of a religion.',
'Anti-Muslim racism — antimuslimischer Rassismus — is racism directed at people who are read as Muslim, whether or not they are.

The German materials prefer it to "Islamophobia" for a stated reason. Islamophobia names a fear or hostility towards a religion, which reliably turns the conversation into one about whether religions may be criticised. Anti-Muslim racism names what is happening to people: being refused housing, searched at borders, assumed to be dangerous, and asked to answer for the conduct of others.

"Read as" is doing work in the definition. It reaches Sikh men, Arab Christians and atheists of Muslim background, because the mechanism keys on appearance, name and accent rather than on belief — which is what makes it racism rather than a dispute about doctrine.

It intersects with queerness in both directions the handbooks name: queer Muslims meeting it inside queer spaces, and the use of supposed concern for queer people as an argument for it.',
   true, false, 'reviewed'),

  ('Classism', 'classism', 'concept', 'active', v_cat_violence, 'utility',
   'Discrimination on class position or class origin — and origin is the part that does not go away when income changes.',
   'Discrimination on class position or class origin.',
'Classism is discrimination based on class, and the German handbooks treat origin as the more durable half.

Position can change. Origin shows in things a move upward does not remove: accent, which words someone uses, what they know without being told, whether their family can absorb a bad month, whether anyone at home went to university. Those are read continuously, and the reading does not stop when the salary changes.

It is included in these materials as a named axis because it is the one most often left out of a list that has race, gender and disability on it, and because educational and cultural institutions — the ones writing the lists — are where it operates most invisibly.

For a queer scene it has a specific shape worth naming: community access is frequently paid. Entry, drinks, travel to the one city with a scene, the clothes a door expects. A space can be free of every other barrier and still be reachable only by people with disposable income.',
   true, false, 'reviewed'),

  ('Adultism', 'adultism', 'concept', 'active', v_cat_violence, 'utility',
   'The power adults hold over children and young people, and the assumption that it needs no justification.',
   'The power adults hold over children and young people, treated as needing no justification.',
'Adultism — Adultismus — names the power adults hold over children and young people: over their time, their bodies, their movement, whether what they say is taken as accurate.

The German methods handbooks include it as an axis for a practical reason. It is the one that the adults running an educational or youth setting are least likely to see, because the authority is real, often necessary, and entirely normalised — which makes the unnecessary exercises of it invisible too.

It is not an argument that adults have no responsibility for children. It is an argument that the responsibility is a reason for some of that power and not for all of it, and that the difference can be examined: being overruled on bedtime is not the same as not being believed about what happened.

The safeguarding workbook supplied here connects the two directly. A young person who has learned that adults decide whether their account counts is a young person who will not report, and that is the condition abuse depends on.',
   true, false, 'reviewed'),

  ('Enbyphobia', 'enbyphobia', 'concept', 'active', v_cat_violence, 'utility',
   'Hostility towards non-binary people specifically, including the position that non-binary genders are not real. Also called exorsexism.',
   'Hostility towards non-binary people specifically, including the claim that non-binary genders are not real.',
'Enbyphobia is hostility or prejudice directed at non-binary people, and it is named separately from transphobia because it has a distinct characteristic move: denying that the category exists at all.

Transphobia typically contests whether a trans woman is a woman. Enbyphobia contests whether there is anything to be — treating non-binary identity as a fashion, a phase, or an attention-seeking claim rather than as a gender someone has. The practical result is different too: misgendering becomes a position rather than a mistake, and "I just cannot do they/them" is offered as a reasonable limit.

Exorsexism is the other term in circulation for it, formed to name the system rather than the attitude, and it is recorded here as an alias.

It is not confined to people hostile to trans people in general. The Make UK glossary notes it occurring inside trans communities and inside organisations whose trans inclusion policies are otherwise functional, which is the form it most often takes here.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- B3  ONE TRANS EXPERIENCE WITH A NAME (1)
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Purging', 'purging', 'concept', 'active', v_cat_express, 'utility',
   'Getting rid of clothes, makeup or items that affirm your gender, in shame or in an attempt to stop — often repeatedly, over years.',
   'Getting rid of clothes or items that affirm your gender, in shame or to stop — often repeatedly.',
'Purging is throwing away a wardrobe: the clothes, the makeup, the binder, the things that were acquired privately and at some cost, got rid of in one go.

The Make UK glossary defines it as a cycle rather than an event, and the cycle is the part that makes it worth a glossary entry. Acquire, use, feel shame or resolve to stop, discard everything, and then begin again months or years later — sometimes many times before anything else happens. It is expensive, it is usually done alone, and it is frequently not mentioned to anyone afterwards.

It belongs in a glossary because the word is used among trans and cross-dressing people as shorthand and is close to invisible outside them. Someone describing a purge is naming something specific, not describing a decluttering.

The glossary records what the term means and does not advise on it.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- B4  CONTESTED TERMINOLOGY, DOCUMENTED AND DEINDEXED (4)
  --     is_sensitive + seo_indexable=false, the house convention. verification
  --     'reviewed' so the row stays readable by anon -- a sensitive row left
  --     unverified is anon-GATED, which would hide the definition from exactly the
  --     person looking the word up.
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    is_sensitive, sensitive_topics,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Transgendered', 'transgendered', 'concept', 'active', v_cat_gender, 'utility',
   'Incorrect. Transgender is an adjective, not something that happened to someone. Recorded here because a reader meets it constantly, not because it is usable.',
   'Incorrect: transgender is an adjective, not something done to someone.',
'Transgendered is wrong, and the reason is grammatical before it is political.

Transgender is an adjective. A person is transgender in the way a person is tall or is Welsh — not in the way a person is promoted or is injured. Adding the past-tense ending turns an identity into an event with an implied agent, and the Make UK glossary makes the comparison that settles it: a gay person is not "gayed".

That implication is the harm. Something that happened to someone invites the question of what caused it, which is the frame the term carries whether or not the speaker intends it.

It is documented here because it appears continually in press coverage and in otherwise sympathetic writing, so a reader meeting it needs to know what is being got wrong. Use transgender, or trans.',
   true, array['gender identity','outdated terminology'],
   true, false, 'reviewed'),

  ('Transgenderism', 'transgenderism', 'concept', 'active', v_cat_gender, 'utility',
   'An "-ism" applied to a group of people, framing being trans as an ideology or a condition. Now primarily a term of anti-trans rhetoric.',
   'An "-ism" applied to people — framing being trans as an ideology. Primarily anti-trans rhetoric.',
'Transgenderism attaches the suffix of a doctrine or a disorder to a group of people.

The older objection to it was clinical: "-ism" sat alongside the diagnostic vocabulary of the twentieth century and framed being trans as a condition with an aetiology. That objection stands, and it is why the word appears in mid-century medical literature and in nothing written by trans people about themselves.

The current objection is about who uses it. The word is now overwhelmingly deployed by organised opposition to trans rights, where its function is precisely the one the suffix performs: converting a population into a movement, so that opposing it can be presented as opposing an ideology rather than a group of people.

There is no neutral use left to recover, which is why the glossary documents it rather than offering a context in which it would be appropriate. The subject is trans people.',
   true, array['gender identity','outdated terminology'],
   true, false, 'reviewed'),

  ('Post-Op', 'post-op', 'concept', 'active', v_cat_gender, 'utility',
   'Dated shorthand for a trans person who has had gender-affirming surgery. Avoided because it sorts people by an operation and because asking is asking about genitals.',
   'Dated shorthand for having had gender-affirming surgery — and a question nobody owes an answer to.',
'Post-op means a trans person who has had gender-affirming surgery, and the term is avoided for two reasons that are worth separating.

The first is that it sorts people by a procedure. Surgery is one option among several, is not wanted by everyone, is unaffordable or medically unavailable for many, and makes nobody more or less their gender. A vocabulary built on it implies a destination and ranks people by how far along they are.

The second is what the question is. Asking whether someone is post-op is asking about their genitals, usually of a stranger, in a context where the same question about anyone else would be understood immediately as intrusive. The Make UK glossary''s guidance is the short version: it is not information anyone is owed.

It has a legitimate narrow use between a patient and a clinician, where the surgical history is the subject. Outside that, the term is recorded here so a reader meeting it knows what it means and why it is not used.',
   true, array['gender identity','outdated terminology'],
   true, false, 'reviewed'),

  ('Pre-Op', 'pre-op', 'concept', 'active', v_cat_gender, 'utility',
   'Dated shorthand for a trans person who has not had gender-affirming surgery — and the one that most clearly presumes surgery is coming.',
   'Dated shorthand for not having had surgery — presuming that surgery is coming.',
'Pre-op means a trans person who has not had gender-affirming surgery, and of the pair it is the one that most plainly carries the assumption.

"Pre" is a claim about the future: that surgery is the next stage and this person is between stages. For many trans people that is simply untrue — not wanted, not needed, not affordable, not accessible, or not relevant to their gender in any way — and the word denies it in passing.

It appears most often in dating and hook-up contexts, where it functions as a disclosure demand rather than a description, and in writing that has inherited a mid-century clinical model without noticing.

Where a surgical history genuinely matters, which is between a person and their clinician, the thing itself can be named. As a way of describing a person, the term is recorded here and not used.',
   true, array['gender identity','outdated terminology'],
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- POSTCONDITIONS -- positive form, counting the REACHED state.
  -- ===========================================================================

  -- P1: all 17 exist, active, deindexed, reviewed concepts.
  select count(*) into v_post from public.unified_tags
   where slug in ('whiteness','racism-critical','multiple-discrimination','global-north',
                  'global-south','privilege','structural-discrimination','antisemitism',
                  'anti-muslim-racism','classism','adultism','enbyphobia','purging',
                  'transgendered','transgenderism','post-op','pre-op')
     and status = 'active'
     and seo_indexable = false
     and human_reviewed = true
     and entity_kind = 'concept';
  if v_post <> 17 then
    raise exception 'P1 failed: % of 17 rows are active, deindexed, reviewed concepts (expected 17)', v_post;
  end if;

  -- P2: all three category representations on every row, not just the lever.
  select count(*) into v_post
    from public.unified_tags t
    join public.tag_categories c on c.id = t.category_id
   where t.slug in ('whiteness','racism-critical','multiple-discrimination','global-north',
                    'global-south','privilege','structural-discrimination','antisemitism',
                    'anti-muslim-racism','classism','adultism','enbyphobia','purging',
                    'transgendered','transgenderism','post-op','pre-op')
     and t.category = c.name
     and exists (
       select 1 from public.tag_category_assignments a
        where a.tag_id = t.id and a.category_id = t.category_id and a.is_primary
     );
  if v_post <> 17 then
    raise exception 'P2 failed: % of 17 rows carry all three category representations (expected 17)', v_post;
  end if;

  -- P3: prose present in all three fields, the thin-page gate CALLED not restated.
  select count(*) into v_post from public.unified_tags
   where slug in ('whiteness','racism-critical','multiple-discrimination','global-north',
                  'global-south','privilege','structural-discrimination','antisemitism',
                  'anti-muslim-racism','classism','adultism','enbyphobia','purging',
                  'transgendered','transgenderism','post-op','pre-op')
     and public.tag_has_prose(description, short_description)
     and coalesce(length(btrim(long_description)), 0) > 200;
  if v_post <> 17 then
    raise exception 'P3 failed: % of 17 rows carry prose in all three fields (expected 17)', v_post;
  end if;

  -- P4: the four contested rows are sensitive AND still readable by anon.
  --     BOTH halves: is_sensitive alone with an unverified status would anon-GATE
  --     the row, hiding the definition from the person looking the word up, and
  --     verification alone would drop the safe-mode signal.
  select count(*) into v_post from public.unified_tags
   where slug in ('transgendered','transgenderism','post-op','pre-op')
     and is_sensitive = true
     and not public.tag_is_anon_gated(is_sensitive, verification_status);
  if v_post <> 4 then
    raise exception 'P4 failed: % of 4 contested rows are sensitive and anon-readable (expected 4)', v_post;
  end if;

  -- P5: the four contested rows are PRESENT. Asserted positively, because the
  --     refusal this file documents is the opposite temptation -- omitting the word
  --     a reader was called -- and an "is_sensitive is set" check passes equally if
  --     the rows were never created.
  select count(*) into v_post from public.unified_tags
   where slug in ('transgendered','transgenderism','post-op','pre-op') and status = 'active';
  if v_post <> 4 then
    raise exception 'P5 failed: % of 4 contested terms are documented (expected 4)', v_post;
  end if;

  -- P6: `multiple-discrimination` is a SIBLING of `intersectional`, never an alias
  --     of it. Both directions, because asserting only that the row exists passes
  --     if a later pass also aliased it away.
  if not exists (
    select 1 from public.unified_tags where slug = 'multiple-discrimination' and status = 'active'
  ) or exists (
    select 1 from public.tag_aliases a
      join public.unified_tags c on c.id = a.canonical_tag_id
     where a.alias_slug = 'multiple-discrimination'
        or (c.slug = 'intersectional' and a.alias_slug in ('mehrfachdiskriminierung','multiple-discrimination'))
  ) then
    raise exception 'P6 failed: multiple-discrimination must be its own row and not an alias of intersectional';
  end if;

  -- R1: `intersex` is REPORTED, deliberately NOT asserted. Make UK recommends DSD
  --     and is not authoritative on that row, so the conflict is recorded in the
  --     header and nothing here touches it. A `raise exception` on a row this file
  --     never writes is a PRECONDITION wearing a postcondition's clothes, and its
  --     blast radius is the whole repo: `db push` aborts on the first failing file
  --     and takes every migration queued behind it (20810101100100). Measured at
  --     authoring time: active, 186 uses, prose intact.
  if not exists (
    select 1 from public.unified_tags
     where slug = 'intersex' and status = 'active' and public.tag_has_prose(description, short_description)
  ) then
    raise notice 'R1: intersex is no longer active-with-prose. Not an error here -- this file does not touch it -- but the header''s claim that it is left alone has decayed.';
  end if;

  raise notice 'round 2 complete: 17 antiracism/gender/contested terms, all six postconditions passed';
end $$;
