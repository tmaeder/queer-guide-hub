-- Glossary: definitions for the last 23 active terms with no description.
--
-- These are the rows docs/audits/2026-12-18-empty-glossary-rows.md sorted into
-- "leave": marketplace material facets, generic words, the five rows kept out of
-- the merges because their tagged content would be mis-tagged, and a few coined
-- terms. They now get a plain description each, so no active glossary row is left
-- empty. They stay what they are: nothing is merged, published or re-filed.
--
-- How each group is written:
--   * Material facets (mat-*) describe the material as it matters for toys and
--     gear, chiefly whether it can be cleaned and shared.
--   * metal: its 132 tagged products are metal chains, cuffs, pinwheels and
--     jewellery, so it is defined as metal gear, not the music genre.
--   * aggression, 1950s-household, corporal-punishment, interrogation and gloves
--     keep their tagged news and products, so each definition covers the general
--     sense first and the kink sense second.
--   * affectionate-cruelty: no published definition was found, so the text says
--     only what the two words mean together and does not claim more.
--
-- Scope: `description` and `short_description` only, and only where the
-- description is empty. Rows stay unpublished (seo_indexable = false).

select set_config('app.actor', 'migration:99991797600988_glossary_last_empty_definitions', true);

create temporary table _def (
  slug text primary key, descr text not null, summ text not null
) on commit drop;

insert into _def (slug, descr, summ) values
-- Consent and relationships
('honesty',
 'Being truthful with partners about wants, limits, health and other relationships. In sex and kink it is what consent rests on: agreement given on false information is not informed agreement.',
 'Being truthful with partners; the basis of informed consent.'),
('mutual-respect',
 'Each person treating the other''s limits, identity and choices as equally valid, including when they differ from their own.',
 'Treating each other''s limits and choices as equally valid.'),
('nonverbal-communication',
 'Signals given without words, such as body language, breathing, facial expression and agreed gestures. Useful during sex and play, especially when speech is hard, but best agreed in advance and checked rather than guessed.',
 'Body language and agreed signals used alongside or instead of words.'),
('respect',
 'Regard for another person''s dignity, autonomy and limits. In relationships and play it shows in honouring a no, using someone''s name and pronouns, and keeping agreements.',
 'Regard for another person''s dignity, autonomy and limits.'),
('responsibility',
 'Owning the effects of one''s actions on partners and others: keeping agreements, disclosing what matters, and repairing harm when something goes wrong.',
 'Owning the effects of one''s actions on partners and others.'),
('lgbtq-issues',
 'Topics that particularly affect lesbian, gay, bisexual, trans and queer people, such as legal recognition, discrimination, health care, safety and representation.',
 'Topics that particularly affect LGBTQ+ people.'),
-- Dynamics and roles
('1950s-household',
 'A relationship or role-play style modelled on 1950s household roles, with one partner leading the home and the other keeping it, often combined with domestic discipline. As a kink it is a chosen arrangement between adults, not a claim about how anyone should live.',
 'A relationship or role-play style modelled on 1950s household roles.'),
('affectionate-cruelty',
 'Cruelty, teasing or sadism in play that is delivered with evident fondness, so the harshness and the care are felt at the same time.',
 'Cruelty in play delivered with evident fondness.'),
('aggression',
 'Hostile or forceful behaviour toward others, from verbal abuse to physical attack; much reporting on it concerns homophobic and transphobic violence. In kink, consensual rough play uses aggression as an agreed part of a scene, which is different from aggression against someone who has not agreed.',
 'Hostile or forceful behaviour; in kink, an agreed part of rough play.'),
('attention',
 'In D/s, the focus a dominant gives a submissive, used as a reward, a need or something withheld as part of the dynamic. Attention-seeking behaviour such as bratting is often a way to ask for it.',
 'In D/s, focus given as a reward or withheld as part of the dynamic.'),
('bisexual-masters-mistresses',
 'Dominants who are bisexual and play with partners of more than one gender. Used as a label for finding partners in kink communities.',
 'Bisexual dominants who play with partners of more than one gender.'),
('corporal-punishment',
 'Physical punishment such as spanking, caning or strapping. Imposed on children or prisoners it is banned in many countries as a human-rights violation; between consenting adults it is a form of impact play and discipline.',
 'Physical punishment; between consenting adults, a form of impact play.'),
-- Fetishes and gear
('accents',
 'Attraction to the way someone speaks, particularly an accent from a particular region or language.',
 'Attraction to a particular accent or way of speaking.'),
('bald-girls',
 'Attraction to women with a shaved or bald head, whether by choice or because of hair loss.',
 'Attraction to women with a shaved or bald head.'),
('gloves',
 'Gloves worn as fashion or gear, especially leather, latex or rubber ones, which are part of leather and rubber dress and of some medical and police role-play. Gloves for fisting and other play are a separate, disposable kind.',
 'Gloves worn as gear or fashion, especially leather, latex or rubber.'),
('interrogation',
 'Questioning by police, the military or other authorities. In kink, a staged version of it is interrogation play.',
 'Questioning by police or the military; in kink, interrogation play.'),
('metal',
 'Gear and accessories made of metal, such as chains, cuffs, collars, cock rings, pinwheels and jewellery. Metal is heavy and cold to the touch, can be warmed or chilled for temperature play, and in solid stainless steel or titanium is non-porous and easy to clean.',
 'Gear and accessories made of metal.'),
-- Material facets
('mat-glass',
 'Toys made of glass, usually borosilicate. It is non-porous, can be boiled or washed thoroughly, and can be warmed or chilled; check it for chips or cracks before each use.',
 'Toys made of glass; non-porous and easy to clean.'),
('mat-gold',
 'Items made of or plated with gold, mostly jewellery and body jewellery. Solid gold of 14 carats or more is suitable for healing piercings; gold plating can wear through and is not.',
 'Gold and gold-plated items, mostly jewellery.'),
('mat-latex',
 'Items made of natural rubber latex, such as clothing, condoms and some toys. It needs to be kept away from oil-based lube, which weakens it, and it can cause allergic reactions.',
 'Natural rubber latex: clothing, condoms and some toys.'),
('mat-silicone',
 'Items made of silicone, the most common material for body-safe toys. Platinum-cured silicone is non-porous and easy to clean; silicone-based lube can damage silicone toys, so water-based lube is usually used with them.',
 'Silicone, the most common material for body-safe toys.'),
('mat-silver',
 'Items made of or finished in silver, mostly jewellery, harness hardware and accessories. Sterling silver tarnishes and is not suitable for fresh piercings.',
 'Silver and silver-finished items, mostly jewellery and hardware.'),
('mat-stainless-steel',
 'Items made of stainless steel, such as cock rings, chastity cages, plugs and chains. Medical-grade steel is non-porous, heavy and easy to clean, and can be warmed or chilled.',
 'Stainless steel gear and toys; non-porous and easy to clean.');

update unified_tags t set
  description = d.descr,
  short_description = coalesce(nullif(btrim(t.short_description), ''), d.summ)
from _def d
where t.slug = d.slug
  and t.status = 'active'
  and coalesce(btrim(t.description), '') = '';

-- POSTCONDITIONS. Asserted as absences, so a database rebuilt from migrations,
-- which does not hold every one of these rows, passes too.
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

  -- C: no row carrying the text this file wrote is indexable.
  select count(*) into v_bad
  from _def d
  join unified_tags t on t.slug = d.slug
  where t.seo_indexable and t.description = d.descr;
  if v_bad <> 0 then
    raise exception 'postcondition C: % listed row(s) are indexable', v_bad;
  end if;
end
$verify$;
