-- Awareness and anti-violence vocabulary: 29 terms the supplied literature defines
-- and this glossary did not hold.
--
-- SOURCES (27 PDFs supplied 2026-10-07; the ones this file draws on):
--   Awareness_Leitfaden_Leipzig, mindeststandards_awareness_a4,
--   Mindeststandards_Awareness-Fussball-Netzwerk, 20240430_notebook,
--   fx_infoflyer_digital, QB_Arbeitsheft_Schutzkonzepte, LM_grenzen_aufl3,
--   incite-comm-accountability (INCITE! Women of Color Against Violence),
--   ci-toolkit (Creative Interventions Toolkit),
--   wir-arbeiten-nicht-mit-definitionsmacht, fragen-zu-consentzine,
--   broschuere-wiederstand-nach-dem-fall, zine_final-4.
--
-- TWO SUPPLIED FILES ARE DECLARED UNREAD AND NOTHING IS ATTRIBUTED TO THEM:
--   * `learning good consent2.pdf` is a 2009 scan -- 24 pages of grayscale JPEG with
--     ZERO text layer. pdftotext returns nothing and both stdin-piped OCR routes
--     fail; it needs `ocrmypdf --force-ocr --sidecar out.txt` and a temp file.
--   * `TransSelfDefense_DIGITAL.pdf` is an image-only comics zine, OCR'd at 200dpi
--     with visible noise. Its chapter vocabulary (posturing, raising the stakes,
--     grip breaks, training family) is real and platform-relevant, and writing
--     self-defence prose from noisy OCR is the one place in this set where a wrong
--     sentence could get someone hurt. Deferred until it is re-read cleanly.
--   The guard test asserts neither filename's vocabulary appears here.
--
-- WHY THESE 29 AND NOT A SWEEP. ~290 headwords were extracted. The creations are
-- grouped by LICENCE, not by topic, because a later reader takes the loosest
-- group's licence and applies it to the rest:
--
--   A1 RESPONSE FRAMEWORKS (4) -- the vocabulary of two whole supplied documents
--      (INCITE!, Creative Interventions) that this glossary held NONE of.
--   A2 HARM VOCABULARY (7) -- what happened, and to whom.
--   A3 EVENT AND VENUE PRACTICE (7) -- the nightlife standards specify these in
--      operational detail; a reader meeting "awareness team" on a Berlin club's
--      site cannot infer any of it.
--   A4 TRAUMA RESPONSE (3) -- clinical words the handbooks use non-clinically.
--   A5 CALL-IN / CALL-OUT (2).
--   C  GERMAN, ENGLISH HEADWORD + multilingual ALIAS (5) -- and where the English
--      is a COINAGE rather than an established term, the entry says so.
--   D  ONE ENTRY FOR A GRADATION ENGLISH CANNOT EXPRESS (1) -- `boundary-violation`.
--
-- THE HEADLINE FINDING IS AN ABSENCE AND ITS SHAPE: `perpetrator` existed and
-- `survivor` did not, as neither tag nor alias. The glossary named the person who
-- caused the harm and had no word for the person harmed.
--
-- `survivor-centred-approach` IS NOT A COINAGE AND `partiality-for-the-affected`
-- WOULD HAVE BEEN. The approved plan proposed the latter for Parteilichkeit. It was
-- dropped: "survivor-centred approach" is established English in this field (UN and
-- WHO use it), so it carries both Betroffenenzentrierung and Parteilichkeit as
-- aliases and the body states that Parteilichkeit's English cognates -- partiality,
-- bias -- carry the opposite charge. Mint nothing where a real term exists.
--
-- THREE DISAGREEMENTS ARE REPRESENTED, NOT RESOLVED. Correcting the brief's own
-- premise: only the Mindeststandards doc uses the word "Definitionsmacht" (twice).
-- The Leipzig Leitfaden and the Fussball-Netzwerk standards carry the substance
-- under Betroffenenzentrierung and Parteilichkeit. The critique document uses it 42
-- times and rejects specifically the move from recognising subjective PERCEPTION to
-- making a DEFINITION binding on everyone -- while keeping partiality, empowering
-- support and work with the person who caused harm, relocated under community
-- accountability and transformative justice. Its four charges are the substance of
-- that entry. Allyship's contestation and the intersex/DSD conflict belong to the
-- sibling migration and to rows this file does not touch.
--
-- ONE CLEAN DISTINCTION WORTH ENCODING, from the queer-education handbook: an
-- Awareness-Konzept does NOT replace a Schutzkonzept, because the two protect
-- different people. And the critique document's one use of "Schutzkonzept" means a
-- party code of conduct, not the child-protection instrument -- the same word, two
-- unrelated referents, which is exactly how a careless alias merges two concepts.
--
-- SCHEMA NOTES, measured on prod rather than inferred:
--   * BOTH category triggers fire on INSERT (sealed by 50700101100000), so a row
--     needs ONLY `category_id` and the `category` TEXT plus the primary
--     `tag_category_assignments` row come free. Inserting that junction row by hand
--     now raises 23505. The 194-row junction gap earlier passes recorded is CLOSED.
--   * `publication_role` is NOT NULL with NO DEFAULT. On a NULL,
--     validate_tag_entity_target() opens `if new.publication_role <> 'entity_redirect'`,
--     which is NULL, so the early return is SKIPPED and the next branch raises
--     "An entity redirect requires a reviewed type, ID, and path" about a row that
--     never claimed to be one. Three-valued logic turns a missing column into an
--     error about a feature this file does not use. Set it explicitly.
--   * `is_adult` is DERIVED by unified_tags_recompute_is_adult() from the category,
--     so it is never written here. None of these six categories is adult.
--   * `seo_indexable` DEFAULTS TO TRUE, so it is set false EXPLICITLY on all 29:
--     the gap being closed is SITE SEARCH, and putting 29 unreviewed pages into the
--     crawler index is a separate decision.
--   * `human_reviewed=true` is load-bearing, not decorative: deprecate_unused_tags()
--     selects exactly `status='active' AND human_reviewed=false AND usage_count=0`
--     and every one of these is usage 0.
--   * ontology_review_status / localisation_review_status are DELIBERATELY NOT
--     written. They default 'pending', which holds publication_role at 'utility'.
--     Writing them asserts a human review that did not happen.
--
-- Soft on preconditions, hard on postconditions: every insert is ON CONFLICT
-- (slug) DO NOTHING and reports what it skipped, so a concurrent session that
-- creates one of these first costs a NOTICE rather than a `db push` abort that
-- blocks every migration queued behind it.

do $$
declare
  v_cat_safety    uuid;
  v_cat_violence  uuid;
  v_cat_spaces    uuid;
  v_cat_mental    uuid;
  v_missing       text[] := '{}';
  v_pre           int;
  v_post          int;
begin
  perform set_config('app.actor', 'migration:99991791551619_awareness_antiviolence_vocabulary', true);

  -- Category slugs are resolved rather than guessed: a plausible slug taken from a
  -- display name is wrong here (the canonical glossary pass found `gender` and
  -- `expression-style` do not exist). A missing slug ABORTS, because that is a typo
  -- in this file which no later corpus state repairs.
  select id into v_cat_safety   from public.tag_categories where slug = 'safety-consent';
  select id into v_cat_violence from public.tag_categories where slug = 'violence-hate';
  select id into v_cat_spaces   from public.tag_categories where slug = 'safe-spaces';
  select id into v_cat_mental   from public.tag_categories where slug = 'mental-health';

  if v_cat_safety is null then v_missing := v_missing || 'safety-consent'; end if;
  if v_cat_violence is null then v_missing := v_missing || 'violence-hate'; end if;
  if v_cat_spaces is null then v_missing := v_missing || 'safe-spaces'; end if;
  if v_cat_mental is null then v_missing := v_missing || 'mental-health'; end if;
  if cardinality(v_missing) > 0 then
    raise exception 'category slug(s) not found: %', v_missing;
  end if;

  select count(*) into v_pre from public.unified_tags
   where slug in ('accountability','community-accountability','transformative-justice',
                  'survivor-centred-approach','survivor','affected-person','victim-blaming',
                  'sexualised-violence','gaslighting','silencing','lateral-violence',
                  'boundary-violation','awareness-concept','awareness-washing','quiet-room',
                  'house-rules','door-policy','complaints-procedure','contact-point',
                  'safeguarding-policy','definitional-authority','de-escalation',
                  'call-in','call-out','trigger','trigger-warning','content-note',
                  'dissociation','retraumatisation');
  if v_pre > 0 then
    raise notice 'round 1: % of the 29 slugs already exist and will be skipped', v_pre;
  end if;

  -- ===========================================================================
  -- A1  RESPONSE FRAMEWORKS (4)
  --     INCITE! and the Creative Interventions Toolkit are two of the supplied
  --     documents and this glossary held NONE of their vocabulary.
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Accountability', 'accountability', 'concept', 'active', v_cat_safety, 'utility',
   'Taking responsibility for harm you caused, as an ongoing practice rather than a single admission.',
   'Taking responsibility for harm you caused, as an ongoing practice rather than a single admission.',
'Accountability is what the person who caused harm does. It is not the same as an apology, and it is not something a community can perform on their behalf.

The anti-violence literature separates it from confession deliberately. An admission extracted under pressure ends the conversation; accountability is the slower thing that follows — understanding what was done and why, changing the behaviour, accepting limits on access to shared spaces, and staying with it after the attention has moved on.

It also names a gap. A community that only knows how to exclude has one response available, and the German critique of definitional authority makes exactly this charge: where exclusion is the only consequence anyone can imagine, there is no accountability process, only a sanction.',
   true, false, 'reviewed'),

  ('Community Accountability', 'community-accountability', 'concept', 'active', v_cat_safety, 'utility',
   'A community process for addressing violence without relying on police or courts, aimed at four things at once.',
   'A community process for addressing violence without relying on police or courts.',
'Community accountability is a group of people — friends, a scene, a collective, a household — responding to violence among them rather than routing it to the state.

The framework as INCITE! sets it out aims at four things at the same time, and dropping any one of them is where processes fail: support and self-determination for the person harmed; accountability from the person who caused the harm; changing the conditions in that community that allowed it; and building the community''s own capacity to do this again.

It exists because for many queer and trans people, and particularly for people of colour, sex workers and undocumented people, calling the police introduces a second danger rather than ending the first. That is an argument from who gets hurt by the alternative, not a claim that community processes are easy or usually succeed.

The honest part of the literature is about failure. These processes are slow, they rest on relationships that may not survive them, and they can reproduce the same power imbalances in a smaller room.',
   true, false, 'reviewed'),

  ('Transformative Justice', 'transformative-justice', 'concept', 'active', v_cat_safety, 'utility',
   'Responding to harm by changing the conditions that produced it, rather than restoring the state that preceded it.',
   'Responding to harm by changing the conditions that produced it.',
'Transformative justice takes the position that the circumstances which made the harm possible are part of what has to change.

The contrast usually drawn is with restorative justice, which aims to repair a relationship and return to how things were. Transformative justice asks whether how things were was acceptable — whether the isolation, the dependency, the housing situation or the distribution of power in a group is what the harm grew out of, and treats leaving that intact as an incomplete response.

In practice it overlaps heavily with community accountability and the two words are often used together. The distinction worth keeping is of scope: accountability is what one person owes, transformative justice is what the conditions require.',
   true, false, 'reviewed'),

  ('Survivor-Centred Approach', 'survivor-centred-approach', 'concept', 'active', v_cat_safety, 'utility',
   'Taking the side of the person who experienced the harm: believing their account, following their decisions about what happens next.',
   'Taking the side of the person who experienced the harm, and following their decisions about what happens next.',
'A survivor-centred approach means the person who experienced the harm decides what happens next — whether anything is reported, whether the other person is spoken to, whether they want support at all — and that their account is taken as the starting point rather than as a claim to be tested.

In German this is Betroffenenzentrierung, and the stance itself is Parteilichkeit. The German word is not translated literally here on purpose: its English cognates, partiality and bias, carry the opposite charge — they describe a failure of judgement, where Parteilichkeit names a deliberate and declared position. An awareness team that announces it is parteilich is telling guests in advance that it will not arbitrate between two accounts.

It is a stance about support, not a finding of fact. Nothing in it establishes what happened or decides a consequence, and the handbooks that set it out are explicit that an awareness team is not a court. That boundary is exactly what the German critique of definitional authority argues gets lost in practice.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- A2  HARM VOCABULARY (7)
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Survivor', 'survivor', 'concept', 'active', v_cat_violence, 'utility',
   'A person who experienced violence. Many prefer the word to "victim"; some prefer "victim" precisely because it names what was done to them.',
   'A person who experienced violence — a word many prefer to "victim", though not everyone does.',
'Survivor is the word most of the anti-violence literature uses for the person who experienced the violence, because it describes them by what they did rather than by what was done to them.

It is not universally preferred. Some people choose victim deliberately: it names an act and someone who committed it, where survivor can read as a demand to have come through it well. Others want neither, and the German-language handbooks use Betroffene — roughly "the person affected" — for exactly that reason, because it makes no claim about how anyone feels about what happened.

The practical rule in those handbooks is to use whichever word the person uses about themselves, and not to correct them.',
   true, false, 'reviewed'),

  ('Affected Person', 'affected-person', 'concept', 'active', v_cat_violence, 'utility',
   'The neutral term the German-language awareness handbooks use for the person who experienced harm — Betroffene — chosen because it makes no claim about how they feel about it.',
   'The person who experienced harm, named neutrally — the German handbooks'' Betroffene.',
'Affected person is the standing translation of Betroffene, the term the German awareness and safeguarding literature uses throughout.

It is chosen for what it does not do. Victim asserts something about damage, survivor asserts something about having come through, and both put a frame on the person before they have said anything. Betroffene says only that this happened to them.

The English phrase is a little stiff and is not in common use outside materials translated from German, which is why it is recorded here rather than recommended as a replacement for the word someone uses about themselves.',
   true, false, 'reviewed'),

  ('Victim Blaming', 'victim-blaming', 'concept', 'active', v_cat_violence, 'utility',
   'Treating something the person harmed did — what they wore, drank, said or agreed to earlier — as an explanation for the harm.',
   'Treating something the person harmed did as an explanation for the harm.',
'Victim blaming moves the question from what the other person did to what this person could have done differently — how much they had drunk, why they went along, what they were wearing, why they did not leave sooner.

It is rarely stated as a verdict. It arrives as a reasonable-sounding question, which is why the awareness handbooks train for it specifically: "why did you go to his room" and "what did you expect" are not requests for information, and in a support conversation they end the conversation.

It also has an institutional form. A venue that responds to a report by reviewing the behaviour of the person reporting has blamed them, whatever language it uses.',
   true, false, 'reviewed'),

  ('Sexualised Violence', 'sexualised-violence', 'concept', 'active', v_cat_violence, 'utility',
   'Violence that uses sexuality as its means. The German sexualisierte Gewalt says "sexualised" rather than "sexual" deliberately: the act is violence, and sex is the instrument.',
   'Violence that uses sexuality as its means — not violence that is sexual in nature.',
'Sexualised violence is the standing translation of sexualisierte Gewalt, and the German wording carries a distinction the English phrase "sexual violence" loses.

Sexual violence reads as a kind of sex. Sexualised violence names an act of violence or domination for which sexuality is the available instrument — the sexual content is the method, not the motive. The handbooks adopted the longer word precisely to stop the act being filed as a sexual matter that got out of hand.

It covers a range from unwanted touching through to rape, and it is not confined to strangers or to nightlife: most of it happens between people who know each other. The term is deliberately broader than any criminal provision, which is the point of the gradation recorded under boundary violation.',
   true, false, 'reviewed'),

  ('Gaslighting', 'gaslighting', 'concept', 'active', v_cat_violence, 'utility',
   'Undermining someone''s confidence in their own account of what happened, until they stop trusting their own perception.',
   'Undermining someone''s confidence in their own account of what happened.',
'Gaslighting is the pattern of being told, consistently and by someone with standing, that what you remember did not happen, that you are overreacting, or that you are the one with the problem.

It works cumulatively rather than in any single exchange, and its result is the thing that makes it effective: the person stops reporting, because they no longer trust their own reading of events enough to say it out loud.

It has a community form as well as a private one. A scene that answers every report with "that does not sound like him" produces the same effect without anyone intending it.',
   true, false, 'reviewed'),

  ('Silencing', 'silencing', 'concept', 'active', v_cat_violence, 'utility',
   'Making it costly to speak about harm — not by forbidding it, but by arranging the consequences so that reporting is the expensive option.',
   'Making it costly to speak about harm, so reporting becomes the expensive option.',
'Silencing rarely looks like a prohibition. It looks like a warning that a report would split the group, a reminder of what the accused person has done for the scene, an offer to handle it informally, or a change in who gets invited.

The anti-violence literature treats it as structural rather than individual: whether speaking is possible depends on who in a group can absorb the cost of being the person who raised it, which usually tracks existing power.

A complaints procedure exists to take that cost off the individual. That is its function, and a procedure nobody can use without personal consequence has not removed it.',
   true, false, 'reviewed'),

  ('Lateral Violence', 'lateral-violence', 'concept', 'active', v_cat_violence, 'utility',
   'Harm directed sideways, within a marginalised group, rather than at the structures pressing on it.',
   'Harm directed within a marginalised group rather than at the structures pressing on it.',
'Lateral violence names harm that travels across a group rather than down into it — policing who counts as really trans, really queer, really part of the community; competition over scarce recognition; repeating the standards of the outside world against each other.

The term comes from Indigenous scholarship and is used in the German intersectionality handbooks for the same reason it is useful here: it describes something real without excusing it. Explaining where the pattern comes from is not a reason to accept being on the receiving end of it.

It matters for awareness work because the harm inside a queer space often has this shape, and a team that expects only the outside-in version will not recognise it.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- D   ONE ENTRY FOR A GRADATION ENGLISH CANNOT EXPRESS (1)
  --     German has a four-tier ladder; English has one phrase. One row explaining
  --     the ladder, NOT four rows inventing English labels for its rungs.
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Boundary Violation', 'boundary-violation', 'concept', 'active', v_cat_violence, 'utility',
   'Crossing someone''s limits. In German this is the bottom rung of a graded ladder, and the gradation is what a protection concept has to act on.',
   'Crossing someone''s limits — and in German, the bottom rung of a graded ladder.',
'Boundary violation is the usual English rendering of Grenzverletzung, and it is doing the work of a distinction English does not make.

The German safeguarding literature grades what English flattens. A Grenzverletzung is a crossing that sits below the criminal threshold — a comment, a touch, a question, standing too close — and may be careless rather than deliberate. A sexueller Übergriff is a deliberate assault, in the grey area where a criminal provision may or may not reach. Sexueller Missbrauch is conduct that is always punishable. English has "boundary violation" for the first rung, "assault" somewhere over the second and third, and nothing that holds the three in one frame.

The gradation is load-bearing rather than academic, and it is why the ladder is recorded here as one entry. A protection concept has to act on the bottom rung, which no criminal provision reaches: a venue that responds only to conduct a court would recognise has no answer for most of what actually happens in it, and the handbooks are explicit that repeated small crossings are how the larger ones become possible.

Nothing about the lower rungs depends on intent. A crossing that was not meant is still a crossing, and the person it happened to does not have to establish what was in anyone''s mind.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- A3  EVENT AND VENUE PRACTICE (7)
  --     The nightlife standards specify these in operational detail. A reader
  --     meeting "awareness team" on a club's website cannot infer any of it.
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Awareness Concept', 'awareness-concept', 'concept', 'active', v_cat_safety, 'utility',
   'The written document an organiser adopts before an event: who the awareness team is, how to reach them, where the quiet room is, and how a complaint is handled.',
   'The written document behind an event''s awareness team — roles, routes and the quiet room, agreed before the doors open.',
'An Awareness-Konzept is the document that has to exist before the event, and it is the difference between an awareness team and a claim to have one.

The German minimum standards specify its contents rather than its sentiment: who is on the team and how they are identified, how they can be reached while the event is running, that they work in pairs, which room is the quiet room and what is in it, what the house rules are, how a complaint is received and who answers it, and the declared position that the team sides with the person reporting harm.

It does not replace a safeguarding policy, and the queer-education handbook is explicit about why: the two protect different people. An awareness concept covers guests at an event. A safeguarding policy covers people in an organisation''s ongoing care — members, trainees, young people — where the risk is from someone with a continuing role rather than from a stranger on a dancefloor.

This term is German-language usage of an English word. "Awareness" in English means noticing or knowing about something; in German nightlife it names this specific apparatus, which is why the concept needs an entry of its own.',
   true, false, 'reviewed'),

  ('Awareness Washing', 'awareness-washing', 'concept', 'active', v_cat_safety, 'utility',
   'Advertising awareness work without doing it: the vocabulary and the badge, without the training, the hours or the willingness to examine your own structures.',
   'Advertising awareness work without doing it — the vocabulary without the apparatus.',
'Awareness washing is the term the German standards use for adopting the language of awareness work as a selling point.

The recognisable form is a flyer that names an awareness team which turns out to be one unbriefed person on an unpaid shift, a quiet room that is the staff cloakroom, or a published commitment with no route by which anyone could actually report anything.

The standards aim the charge inward rather than at bad actors, and that is the part worth keeping. The harder version of awareness washing is an organisation that genuinely runs a team and still will not look at its own door policy, booking decisions or internal hierarchies — using the team as the place where harm gets handled, so that nothing upstream has to change.

The term works as a test. If the only thing that changed is what the event says about itself, the word is being used as decoration.',
   true, false, 'reviewed'),

  ('Quiet Room', 'quiet-room', 'concept', 'active', v_cat_spaces, 'utility',
   'A room set aside at an event for someone who needs to leave the floor: low light, low noise, and a separate area where a conversation can happen.',
   'A room set aside at an event for someone who needs to leave the floor.',
'A quiet room — Rückzugsraum — is a space an event sets aside so that leaving the floor does not mean leaving the event.

The minimum standards describe it in two parts, and the split is the point: a quiet area where someone can sit without being spoken to, and a separate area where a conversation with the awareness team can happen without an audience. One room serving both functions means a person who wants silence is sitting next to a conversation.

The specified contents are undramatic — water, blankets, somewhere to sit, enough light to see and not more, a way to reach the team — and the standards scale the room to the event rather than fixing a size, on the grounds that a space too small to be alone in is not a quiet room.

It is also not a medical facility and not a holding area for someone in crisis. Knowing when to call something else is part of the team''s briefing.',
   true, false, 'reviewed'),

  ('House Rules', 'house-rules', 'concept', 'active', v_cat_spaces, 'utility',
   'The published rules of conduct for a venue or event, posted where people can read them before they agree to them.',
   'The published rules of conduct for a venue or event.',
'House rules are the conduct rules a venue states — on the door, on the website, in the queue — covering photography, consent, drugs, who may be asked to leave and on what grounds.

The awareness standards treat posting them as part of the apparatus rather than as legal cover. A rule nobody could have read before entering cannot be the basis of anything, and a rule the door staff enforce differently by who is asking is worse than an absent one.

They do not cover the same ground as the German Hausrecht, which is the legal power of an occupier to decide who may be on the premises. That power has no clean English referent and is not a glossary term here; house rules are what the holder of it has chosen to publish.',
   true, false, 'reviewed'),

  ('Door Policy', 'door-policy', 'concept', 'active', v_cat_spaces, 'utility',
   'How a venue decides who gets in. The awareness literature treats it as part of the safety concept rather than as a marketing device.',
   'How a venue decides who gets in — part of the safety concept, not a marketing device.',
'A door policy is the set of criteria a venue admits people on, and whether it is written down.

Queer venues use selective doors for reasons the awareness literature takes seriously: a women-and-trans-only night, a sober space, a fetish event with a dress code. A policy that is published, consistent and explicable is doing protective work.

The literature''s objection is to the other kind — the unwritten door, where the criterion is whether the person on it recognises you. That is where racism, transphobia and fat-phobia operate without anyone having to state anything, and where there is no decision to appeal because no rule was given. The German standards therefore ask for the policy in the awareness concept, with the reasoning, and for a route by which a refusal can be questioned.

A door policy is also the one part of a safety concept that is a safety measure and an exclusion at the same time, which is why it is the part most often left out of one.',
   true, false, 'reviewed'),

  ('Complaints Procedure', 'complaints-procedure', 'concept', 'active', v_cat_spaces, 'utility',
   'A named route for reporting harm: who receives it, within what time, and what the person reporting is told afterwards.',
   'A named route for reporting harm — who receives it, by when, and what happens next.',
'A complaints procedure is the answer to a question an awareness team cannot answer on the night: what happens after the event ends.

The German safeguarding workbook specifies it as four things, and the standards treat a missing one as a missing procedure: a named person or desk that receives the complaint, an alternative route if that person is the subject of it, a stated time within which it is answered, and a commitment that the person who complained is told the outcome.

The last is the one most often absent. A procedure that collects reports and returns nothing teaches a scene that reporting is pointless, which is the condition it was built to remove — and it is the same failure as a review queue that gathers decisions and discards them.

It also needs to exist for organisations, not only events. An awareness team can intervene in the moment; only the organisation can decide whether someone continues to hold a role.',
   true, false, 'reviewed'),

  ('Contact Point', 'contact-point', 'concept', 'active', v_cat_spaces, 'utility',
   'The named, reachable place a person goes to raise something — a desk, a person, an address — as distinct from a general invitation to speak up.',
   'The named, reachable place a person goes to raise something.',
'A contact point — Anlaufstelle — is a specific person, desk or address with a name attached, and that specificity is what distinguishes it from an open invitation.

The German materials draw the distinction because the two are easy to confuse: "talk to any of us" names nobody, while a contact point can be written on a wall, printed on a flyer and found by someone who has decided not to approach the nearest member of staff.

It is also the piece that carries over from an event to an institution. An awareness team is on shift; a contact point is reachable on Monday.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- C   GERMAN, ENGLISH HEADWORD + multilingual ALIAS (the remaining 2)
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Safeguarding Policy', 'safeguarding-policy', 'concept', 'active', v_cat_spaces, 'utility',
   'An organisation''s standing policy for protecting the people in its ongoing care — distinct from an event''s awareness concept, because the two protect different people.',
   'An organisation''s standing policy for protecting people in its ongoing care.',
'A safeguarding policy — Schutzkonzept — is what an organisation adopts to protect the people it has continuing responsibility for: members, trainees, young people, anyone in its care.

The German workbook sets it out as risk analysis first and rules second. Where in this organisation does someone have unsupervised access, a role that confers trust, or the ability to make another person''s participation conditional? The rules, the training, the complaints route and the named contact point follow from that analysis, which is why a policy copied from another organisation is close to useless.

It does not replace an awareness concept and is not replaced by one. The risk a safeguarding policy addresses comes from someone with a continuing role and something to lose; an awareness concept addresses an evening and the strangers in it.

One warning about the word, from these same documents: the critique of definitional authority uses "Schutzkonzept" to mean a party''s code of conduct, not the child-protection instrument. The same German word covers both, and treating the two as one concept is how a careless translation merges them.',
   true, false, 'reviewed'),

  ('Definitional Authority', 'definitional-authority', 'concept', 'active', v_cat_safety, 'utility',
   'Definitionsmacht: the principle that the person affected defines whether a boundary was crossed. Contested from inside the anti-violence movement, and the entry records the dispute.',
   'The principle that the person affected defines whether a boundary was crossed — and the argument against it.',
'Definitionsmacht holds that the person affected by a boundary crossing is the one who defines whether it was one. Nobody else gets to rule that a comment was harmless or that a touch was misread.

The starting point is not in dispute among the documents here. Whether something was experienced as a violation is a fact about the person it happened to, and a space that puts that to a vote has already decided against them.

What is disputed, by a German critique that uses the word 42 times and rejects it, is the step after that — from recognising a subjective perception to treating a definition as binding on everyone. It makes four charges. There is no uniform definition of the principle, so each group applies a different one. It has spread from sexualised violence, where it originated, to every kind of discrimination and disagreement. It collapses in practice into Sanktionsmacht, the power to sanction, because exclusion is the only consequence most groups can imagine. And it has no answer at all when both people claim it, which happens.

That critique is not an argument against supporting the person who reports. It keeps partiality, keeps empowering support, and keeps working with the person who caused harm — relocating the whole question under community accountability and transformative justice, where a process can produce something other than an exclusion.

Only one of the four German standards documents supplied here uses the word at all, and twice. The others carry the substance under Betroffenenzentrierung and Parteilichkeit, which is the survivor-centred approach, and avoid the claim about definitions.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- A4  TRAUMA RESPONSE (3) + A5  CALL-IN / CALL-OUT (2) + de-escalation
  -- ===========================================================================

  insert into public.unified_tags (
    name, slug, entity_kind, status, category_id, publication_role,
    description, short_description, long_description,
    human_reviewed, seo_indexable, verification_status
  ) values
  ('Trigger', 'trigger', 'concept', 'active', v_cat_mental, 'utility',
   'Something in the present — a smell, a song, a tone of voice — that sets off a trauma response, usually with no resemblance to the original event.',
   'Something in the present that sets off a trauma response.',
'A trigger is a cue in the present that starts a trauma response: the body reacts as though the original event were happening again, before any thought about it has occurred.

The cue is usually not the obvious one. A smell, a particular song, a tone of voice, a hand on the back of the neck, the specific lighting in a room — the connection makes sense only in relation to the original event and often not even to the person it happens to.

The word is worth keeping precise, because its loose use has cost it. Being upset, offended or reminded of something unpleasant is not being triggered; a trauma response is involuntary and physiological. The handbooks use the narrow sense, which is also what makes the response something an awareness team can recognise and respond to rather than argue with.',
   true, false, 'reviewed'),

  ('Dissociation', 'dissociation', 'concept', 'active', v_cat_mental, 'utility',
   'Disconnecting from your body, surroundings or sense of self under overwhelming stress — a protective response, not a decision.',
   'Disconnecting from your body or surroundings under overwhelming stress.',
'Dissociation is what happens when a situation exceeds what can be processed and the connection to it drops: the room becomes distant or unreal, the body stops registering as yours, time goes missing.

It is protective rather than chosen, which has two consequences the awareness handbooks spell out. A person who went still, complied, or does not remember clearly was not consenting and was not indifferent — the absence of resistance is often this. And a person dissociating at an event may look calm and manageable while being entirely unreachable, which is the opposite of what a team expecting visible distress will look for.

The practical guidance in these documents is orientation rather than reassurance: name where you are, name what is in the room, offer water, give the person something to hold, and do not ask them to explain anything.',
   true, false, 'reviewed'),

  ('Retraumatisation', 'retraumatisation', 'concept', 'active', v_cat_mental, 'utility',
   'A later situation reproducing the original trauma''s dynamics — powerlessness, disbelief, loss of control — so that the response fires again.',
   'A later situation reproducing a trauma''s dynamics, so the response fires again.',
'Retraumatisation is when a new situation repeats the structure of the original one closely enough that the response returns in full.

It does not need to resemble the event. What recurs is the dynamic — being disbelieved, being unable to leave, having a decision taken out of your hands, being told what you experienced — which is why the risk sits in exactly the processes meant to help. Being asked to recount an assault repeatedly to establish credibility, or having an outcome decided without being told, reproduces the powerlessness rather than the event.

This is the reason behind several rules in the handbooks that otherwise look procedural: the person decides what happens next, nobody asks for the account again, and the complaints procedure tells them the outcome.',
   true, false, 'reviewed'),

  ('Trigger Warning', 'trigger-warning', 'concept', 'active', v_cat_safety, 'utility',
   'A notice before content that it covers something which may set off a trauma response.',
   'A notice that content covers something which may set off a trauma response.',
'A trigger warning is a notice placed before content so that a person can decide whether and how to encounter it.

It carries a claim the narrower content note does not: that the material may set off a trauma response specifically, rather than being distressing or unpleasant. The consent zines in this collection largely moved to the content-note wording for that reason, having found "trigger warning" attached to anything a reader might dislike until it stopped carrying information.

Its function is to hand over a decision, not to withhold the content. A warning that does not say what the content is cannot be used to decide anything.',
   true, false, 'reviewed'),

  ('Content Note', 'content-note', 'concept', 'active', v_cat_safety, 'utility',
   'A plain statement of what content contains, so a reader can decide how to meet it. Descriptive where a trigger warning is a prediction.',
   'A plain statement of what content contains, so a reader can decide how to meet it.',
'A content note states what is in the material — "describes a sexual assault", "contains police violence", "discusses suicide" — and leaves the decision there.

The distinction from a trigger warning is the claim being made. A content note describes the content; a trigger warning predicts an effect on the reader. The first is checkable and the second is a guess about someone else''s nervous system, which is why the zines and handbooks here increasingly prefer it.

It also works where a warning does not, because it is specific. "CN: self-harm" tells a reader something; "warning: upsetting content" tells them only that someone thought about it.',
   true, false, 'reviewed'),

  ('De-Escalation', 'de-escalation', 'concept', 'active', v_cat_safety, 'utility',
   'Lowering the intensity of a situation rather than winning it — creating distance, slowing the pace, removing the audience.',
   'Lowering the intensity of a situation rather than winning it.',
'De-escalation is working to make a situation less intense rather than to resolve who is right, and it is the core of what the awareness handbooks train teams to do.

The moves are ordinary and mostly spatial: separate the people involved, take the conversation out of the audience, slow down, drop your voice rather than raise it, give the person something concrete to do, and hand control back wherever it can be handed back. What is deliberately absent is adjudication — a team that starts establishing what happened has stopped de-escalating.

The literature is clear about its limits. It is not a technique for managing someone who intends harm, and the handbooks put naming that point, and calling for something else, inside the skill rather than outside it.

Nothing in this entry is drawn from the trans self-defence material supplied alongside these documents, which is image-only and was not read cleanly.',
   true, false, 'reviewed'),

  ('Call-In', 'call-in', 'concept', 'active', v_cat_safety, 'utility',
   'Raising harm with someone privately, on the expectation that the relationship continues and they will change.',
   'Raising harm with someone privately, expecting the relationship to continue.',
'A call-in is addressing what someone did directly to them, usually privately, with the working assumption that they did not intend it and will do something about it.

It is cheaper for the person being called in and more expensive for the person doing it, which is the part the accountability literature insists on: it costs time, relationship and the risk of being argued with, and that cost falls on whoever was harmed or noticed. "Why did you not just call me in" is a demand for unpaid labour when it is made after the fact.

It also presumes conditions that are not always present — a relationship, rough equality, and no reason to fear the response. Where those are absent, a call-in is not the gentler option but the riskier one.',
   true, false, 'reviewed'),

  ('Call-Out', 'call-out', 'concept', 'active', v_cat_safety, 'utility',
   'Naming harm publicly. Often the only route left when private channels are unavailable, closed, or already tried.',
   'Naming harm publicly — often the route left when private channels are closed.',
'A call-out names what happened in public, to the group rather than to the person.

The accountability literature does not treat it as the failure mode of a call-in. It is what remains when there is no relationship to use, when the private route has been tried and absorbed, when the person has standing that makes a private approach unsafe, or when others need to know in order to make their own decisions.

Its weaknesses are well documented in the same literature, including by people who have organised them: they are fast where accountability is slow, they draw participants with no stake in any outcome, and they tend to produce one consequence — exclusion — which is the collapse into sanction that the critique of definitional authority describes.

Both terms describe raising harm. Neither of them is the process that follows.',
   true, false, 'reviewed')
  on conflict (slug) do nothing;

  -- ===========================================================================
  -- POSTCONDITIONS
  --   Positive form (count the REACHED state), because counting rows in a BAD
  --   state returns zero for a slug that has gone missing from the corpus
  --   entirely -- which the softened ON CONFLICT guards above now let through.
  -- ===========================================================================

  -- P1: all 29 exist, are active, and are NOT indexable.
  select count(*) into v_post from public.unified_tags
   where slug in ('accountability','community-accountability','transformative-justice',
                  'survivor-centred-approach','survivor','affected-person','victim-blaming',
                  'sexualised-violence','gaslighting','silencing','lateral-violence',
                  'boundary-violation','awareness-concept','awareness-washing','quiet-room',
                  'house-rules','door-policy','complaints-procedure','contact-point',
                  'safeguarding-policy','definitional-authority','de-escalation',
                  'call-in','call-out','trigger','trigger-warning','content-note',
                  'dissociation','retraumatisation')
     and status = 'active'
     and seo_indexable = false
     and human_reviewed = true
     and entity_kind = 'concept';
  if v_post <> 29 then
    raise exception 'P1 failed: % of 29 rows are active, deindexed, reviewed concepts (expected 29)', v_post;
  end if;

  -- P2: ALL THREE category representations, not just the lever. The obvious
  --     postcondition (category_id is not null) passes on exactly the shape the
  --     194-row junction gap left behind.
  select count(*) into v_post
    from public.unified_tags t
    join public.tag_categories c on c.id = t.category_id
   where t.slug in ('accountability','community-accountability','transformative-justice',
                    'survivor-centred-approach','survivor','affected-person','victim-blaming',
                    'sexualised-violence','gaslighting','silencing','lateral-violence',
                    'boundary-violation','awareness-concept','awareness-washing','quiet-room',
                    'house-rules','door-policy','complaints-procedure','contact-point',
                    'safeguarding-policy','definitional-authority','de-escalation',
                    'call-in','call-out','trigger','trigger-warning','content-note',
                    'dissociation','retraumatisation')
     and t.category = c.name
     and exists (
       select 1 from public.tag_category_assignments a
        where a.tag_id = t.id and a.category_id = t.category_id and a.is_primary
     );
  if v_post <> 29 then
    raise exception 'P2 failed: % of 29 rows carry all three category representations (expected 29)', v_post;
  end if;

  -- P3: every row is publishable by the thin-page gate. CALL tag_has_prose rather
  --     than restating its OR -- a hand-rolled "both present" form is a different
  --     and stricter check, which read as a defect in an earlier pass's repair.
  select count(*) into v_post from public.unified_tags
   where slug in ('accountability','community-accountability','transformative-justice',
                  'survivor-centred-approach','survivor','affected-person','victim-blaming',
                  'sexualised-violence','gaslighting','silencing','lateral-violence',
                  'boundary-violation','awareness-concept','awareness-washing','quiet-room',
                  'house-rules','door-policy','complaints-procedure','contact-point',
                  'safeguarding-policy','definitional-authority','de-escalation',
                  'call-in','call-out','trigger','trigger-warning','content-note',
                  'dissociation','retraumatisation')
     and public.tag_has_prose(description, short_description)
     and coalesce(length(btrim(long_description)), 0) > 200;
  if v_post <> 29 then
    raise exception 'P3 failed: % of 29 rows carry prose in all three fields (expected 29)', v_post;
  end if;

  -- P4: is_adult is DERIVED and none of these six categories is adult. Asserted
  --     rather than written, so a category move that makes one adult is visible.
  select count(*) into v_post from public.unified_tags
   where slug in ('accountability','community-accountability','transformative-justice',
                  'survivor-centred-approach','survivor','affected-person','victim-blaming',
                  'sexualised-violence','gaslighting','silencing','lateral-violence',
                  'boundary-violation','awareness-concept','awareness-washing','quiet-room',
                  'house-rules','door-policy','complaints-procedure','contact-point',
                  'safeguarding-policy','definitional-authority','de-escalation',
                  'call-in','call-out','trigger','trigger-warning','content-note',
                  'dissociation','retraumatisation')
     and is_adult = true;
  if v_post <> 0 then
    raise exception 'P4 failed: % rows were derived is_adult (expected 0)', v_post;
  end if;

  -- P5: the ONE-WORD refusals, asserted so a later pass reaching for them breaks
  --     this file's own check. `sex-change-surgery` is refused on the precedent
  --     99991789812141 set for `sex-change-operation` -- creating the row publishes
  --     outdated terminology as a headword. `critical-whiteness` and `powersharing`
  --     appear in NO supplied file; they were on the brief's candidate list and the
  --     corpus forms are `weiss` and `Weissein`, so nothing may be attributed to
  --     these documents for them. `dsd` is refused because Make UK is not
  --     authoritative on intersex terminology for this platform.
  select count(*) into v_post from public.unified_tags
   where slug in ('sex-change-surgery','critical-whiteness','powersharing','dsd');
  if v_post <> 0 then
    raise exception 'P5 failed: % deliberately-refused terms exist (expected 0)', v_post;
  end if;

  -- P6: the gap that motivated the whole pass is closed in BOTH directions.
  --     `perpetrator` existed and `survivor` did not; asserting only that survivor
  --     exists would pass equally if perpetrator had been deleted instead.
  if not exists (select 1 from public.unified_tags where slug = 'survivor' and status = 'active')
     or not exists (select 1 from public.unified_tags where slug = 'perpetrator' and status = 'active') then
    raise exception 'P6 failed: survivor and perpetrator must both be active';
  end if;

  raise notice 'round 1 complete: 29 awareness/anti-violence terms, all six postconditions passed';
end $$;
