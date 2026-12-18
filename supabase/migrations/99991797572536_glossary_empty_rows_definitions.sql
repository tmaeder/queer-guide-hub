-- Glossary: definitions for 32 active terms that had no description.
--
-- Part of sorting the 185 active tags with an empty description that no other
-- open PR touches (docs/audits/2026-12-18-empty-glossary-rows.md): 130 merge into
-- a described row (the six glossary_empty_rows_merges_* migrations after this
-- one), 32 are real terms with no live row covering them (this file), and 23 are
-- facets or generic words that are not glossary terms and stay as they are.
--
-- This file runs before the merges because three merges target rows defined
-- here: military-interrogation into interrogation-play, large-objects into
-- big-toys and frogtie (the English name of the tie) into futomomo.
--
-- Scope: `description` and `short_description` only, and only where the
-- description is empty, so a hand edit made first is kept. Nothing else moves:
-- publication role, indexing, category and the link-only bodies stay as they are.
-- All rows stay unpublished (seo_indexable = false), as they are today.
--
-- Deliberately not defined:
--   * affectionate-cruelty: no source could confirm the term, so a definition
--     would be invented.
-- And bbc is defined with its racial-fetishization context, not as a neutral
--     size term.

select set_config('app.actor', 'migration:99991797572536_glossary_empty_rows_definitions', true);

create temporary table _def (
  slug text primary key, descr text not null, summ text not null
) on commit drop;

insert into _def (slug, descr, summ) values
-- Rope and bondage
('box-tie',
 'A rope tie that binds both arms behind the back, with wraps above and below the chest; its Japanese name is takate kote. It loads the upper arms, where the radial nerve runs close to the surface, so numbness, tingling or a weak wrist means untying at once.',
 'A chest-and-arms tie with the arms bound behind the back.'),
('crotch-rope',
 'A rope run between the legs, usually from a waist line at the front to the back, so it presses on the genitals and perineum; in Japanese rope it is called matanawa. Knots tied along it add pressure. Check the skin for chafing and keep it loose enough to slide a finger under.',
 'A rope passed between the legs, often knotted for pressure.'),
('double-column-tie',
 'A rope tie that binds two limbs together, or a limb to an object, such as both wrists, both ankles or a wrist to a bedpost. A good one holds firmly without tightening further under load; a tie that cinches can cut off circulation.',
 'A tie that binds two limbs, or a limb and an object, together.'),
('futomomo',
 'A Japanese rope tie that binds the folded leg, calf against thigh, so the knee stays fully bent; in English it is often called a frogtie. It holds a leg open or folded on the floor and in partial suspensions. Long holds strain the knee and can numb the foot.',
 'A tie that binds the folded leg, calf to thigh; the frogtie.'),
('hip-harness',
 'A rope harness around the hips and upper thighs, used to take weight in a suspension or to anchor other ties. A well-tied one spreads the load across the pelvis instead of the groin.',
 'A rope harness around the hips, often used to take weight in suspension.'),
('karada',
 'A full-body rope harness: a doubled line runs down the front and back of the torso and is opened into a row of diamond shapes. It restricts little movement and is often worn for display or under clothes; the diamond pattern is also called hishi.',
 'A full-torso rope harness made of diamond shapes.'),
('kikkou',
 'A rope harness pattern of hexagons, named after the plates of a tortoise shell, tied across the chest or the whole torso. Like the karada, it is mainly decorative and restricts little movement.',
 'A torso harness tied in a hexagonal, tortoise-shell pattern.'),
('newaza',
 'Rope bondage done on the floor rather than in suspension, from the Japanese for ground technique. Most rope play happens here, and suspension skills are learned on top of it.',
 'Rope bondage on the floor, as opposed to suspension.'),
('elbow-harness',
 'Rope or a strap harness that draws the elbows together behind the back. For many people bringing the elbows close is painful or impossible and strains the shoulders, so how far they come together should follow the person, not the gear.',
 'Rope or a harness that pulls the elbows together behind the back.'),
('covert-bondage',
 'Bondage worn hidden under clothes in public, such as a rope harness, cuffs or a chastity device. People nearby have not agreed to be part of a scene, so it should stay invisible to them.',
 'Rope or restraints worn hidden under clothes.'),
('mummification',
 'Wrapping a person''s whole body, or most of it, in plastic wrap, bandages, tape or a body bag so they cannot move. A wrapped body overheats quickly and breathing can be restricted, so keep the nose and mouth free, keep safety shears within reach and never leave the person alone.',
 'Wrapping someone''s body completely so they cannot move.'),
('failsafe',
 'A way of getting someone out of bondage quickly when something goes wrong, such as a quick-release knot, a spare key within reach or a release on a suspension line. Safety shears are the general failsafe for rope and tape.',
 'A built-in way to release someone from bondage fast.'),
('caging-confinement',
 'Keeping a person in a cage, box or other small enclosed space as part of a scene. The person can panic or overheat and cannot get out alone, so they must be watched the whole time, have air and a signal they can give, and be released at once when they use it.',
 'Confining a person in a cage or small enclosed space.'),
-- Impact and sensation
('flogging',
 'Striking the body with a flogger, a handle with many tails of leather, suede or rubber. Broad, soft tails feel thuddy; narrow, heavy ones sting. The back of the shoulders and the buttocks take it best; avoid the kidneys, spine, neck and joints.',
 'Impact play with a multi-tailed flogger.'),
('hair-pulling',
 'Pulling a partner''s hair during sex or play, usually by gripping a handful close to the scalp so the pull spreads across many hairs. A sharp yank on the ends hurts more and can damage the hair and strain the neck.',
 'Gripping and pulling a partner''s hair during sex or play.'),
('breast-torture',
 'Kink that applies strong sensation to the breasts or chest: squeezing, clamps, slapping, rope or weights. Tight binding cuts off blood flow, so stop at numbness or when the skin turns dark or cold.',
 'Strong sensation applied to the breasts or chest.'),
('mind-control',
 'A fantasy or role-play in which one person seems to control another''s thoughts or will, often through hypnosis, trance or a trigger word. In practice it is a scene the submissive agreed to beforehand, with a safeword that still works however deep the play goes.',
 'Role-play in which one partner seems to control the other''s mind.'),
('body-paint',
 'Paint applied directly to the skin, as art, as costume at parties and parades, or as part of erotic play. Use paint made for skin; craft paint can irritate it or stop it from breathing.',
 'Paint applied to the skin, as art, costume or play.'),
-- Roles and protocol
('kneeling',
 'In D/s, a submissive kneeling before a dominant as a protocol position, a greeting or part of a ritual. Many couples agree on a default kneeling pose; a cushion or mat protects the knees during long holds.',
 'Kneeling as a submissive position or protocol in D/s.'),
('owned',
 'A submissive''s way of describing a consensual power exchange in which they belong to an owner, often marked by a collar or a written agreement. It describes a dynamic agreed between adults, not ownership in any legal sense.',
 'Belonging to an owner in a consensual power exchange.'),
('bladder-bowel-control',
 'A power-exchange practice in which a dominant decides when the submissive may urinate or empty their bowels. Holding urine for long raises the risk of bladder infections, and holding stool causes constipation, so agree a time limit in advance.',
 'A dominant controlling when the submissive may use the toilet.'),
('interrogation-play',
 'Role-play in which one person questions, threatens or pressures a captive partner, often cast as police, soldiers or spies. Because it can resemble real coercion or trauma, it needs careful negotiation and a safeword that ends the scene immediately.',
 'Role-play of a captor questioning a captive.'),
-- Sex and gear
('handjob',
 'Using the hand to stimulate a partner''s penis. The risk of HIV is negligible; herpes and HPV can still pass through skin contact. Lube makes it more comfortable.',
 'Stimulating a partner''s penis with the hand.'),
('big-toys',
 'Sex toys of unusually large size, such as large dildos and plugs, and working up to taking them. Warm up slowly, use plenty of lube and stop at sharp pain or bleeding, which signals a tear.',
 'Unusually large sex toys, and working up to them.'),
('big-cock',
 'Attraction to, or preference for, partners with a large penis. Size preference is common; size queen is the slang for someone who has it.',
 'Attraction to partners with a large penis.'),
('bbc',
 'BBC, short for big black cock, is a porn category and search term that pairs Black men with the stereotype of a large penis. It is widely criticised for reducing Black men to a sexual and racial stereotype, a form of racial fetishization many Black queer men also meet on dating apps.',
 'Porn term pairing Black men with a size stereotype, criticised as racial fetishization.'),
-- Consent
('consent-violation',
 'Sexual or kink activity that goes beyond what someone agreed to, from ignoring a safeword or a limit to removing a condom without consent or carrying on after consent was withdrawn. Many communities respond with incident reports and accountability processes.',
 'Sexual or kink activity that goes beyond what someone agreed to.'),
('consent-check-ins',
 'Short questions or signals during sex or play that confirm a partner still wants to go on, such as asking how they are, a traffic-light scale, or a squeeze signal when speaking is hard. They matter most when intensity changes or the person is gagged.',
 'Brief questions or signals during sex or play that confirm a partner wants to go on.'),
-- Politics
('performative-allyship',
 'Support for a marginalised group that is mainly for show, such as a rainbow logo during Pride with no change to how a company treats queer staff or customers. The term is used for individuals as well as companies.',
 'Visible support for a group that changes nothing for it.'),
('grassroots-movement',
 'A movement built by the people it affects, from local groups upward, rather than directed by established organisations or funders. Much of the queer rights movement began this way, in local groups, bars and protests.',
 'A movement organised from below by the people it affects.'),
('anti-oppression',
 'An approach to activism, social work and organising that looks at how systems such as racism, sexism, homophobia and transphobia work together, and acts to change those systems rather than only their effects.',
 'Work that identifies and challenges overlapping systems of oppression.'),
('social-exclusion',
 'Being shut out of the work, housing, health care, services and community life that others take part in. LGBTQ+ people meet it through discrimination, family rejection and public spaces that are not safe for them.',
 'Being shut out of work, housing, services and community life.');

update unified_tags t set
  description = d.descr,
  short_description = coalesce(nullif(btrim(t.short_description), ''), d.summ)
from _def d
where t.slug = d.slug
  and t.status = 'active'
  and coalesce(btrim(t.description), '') = '';

-- ---------------------------------------------------------------------------
-- POSTCONDITIONS. Asserted as absences, so a database rebuilt from migrations
-- (which does not hold every one of these rows) passes too.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_bad int;
begin
  -- A: no listed row that is active is still without a description.
  select count(*) into v_bad
  from _def d
  join unified_tags t on t.slug = d.slug
  where t.status = 'active' and coalesce(btrim(t.description), '') = '';
  if v_bad <> 0 then
    raise exception 'postcondition A: % listed row(s) still have no description', v_bad;
  end if;

  -- B: no listed row that is active is without a short description.
  select count(*) into v_bad
  from _def d
  join unified_tags t on t.slug = d.slug
  where t.status = 'active' and coalesce(btrim(t.short_description), '') = '';
  if v_bad <> 0 then
    raise exception 'postcondition B: % listed row(s) still have no short description', v_bad;
  end if;

  -- C: no row carrying the text this file wrote was published by it.
  select count(*) into v_bad
  from _def d
  join unified_tags t on t.slug = d.slug
  where t.seo_indexable and t.description = d.descr;
  if v_bad <> 0 then
    raise exception 'postcondition C: % listed row(s) are indexable', v_bad;
  end if;
end
$verify$;
