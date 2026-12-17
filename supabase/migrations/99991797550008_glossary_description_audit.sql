-- Glossary description audit.
--
-- Every ACTIVE `unified_tags` row was checked for description defects:
--
--   defect                                   rows  of which indexable
--   no description                            215   0
--   no short description                      219   0
--   body is only a "for related reading" link 104   0
--   "this tag is for ..." admin register       26   0
--   summary is the tag name, or "A term for X"  5   0
--   summary/description is only a pointer      5   0
--   disambiguation lists                        0
--   Wikidata residue (surname, commune, film)   0   (5 matched; all correct on reading)
--   self-citation ("according to ...")          0
--   scrape timestamps                           0
--   mojibake                                    0
--   HTML in plain-text fields                   0
--   500-character truncations                   0
--   leading/trailing/double whitespace          0
--
-- So every indexable page passes, and the defects sit on unpublished utility
-- rows. This file repairs:
--
--   PART A  summaries that repeat the name ("Design", "Postal worker"), define
--           the term with the term ("A term for tucking"), or give an
--           instruction instead of a definition (bathroom-bills).
--   PART B  pointer-only text ("Related reading: adoption", "Related: Breeding.",
--           "Related gender-health terminology").
--   PART C  empty descriptions on 26 rows where an empty definition matters:
--           law, sexual health, substances, kink community, gender, and the
--           news-education facet (1,545 uses).
--
-- Each write only fills an empty field or replaces the exact pointer text it
-- names, so a row someone has edited since is left alone.
--
-- NOT DONE, and why:
--   * 189 further empty rows in Practices & Play, Politics & Activism,
--     Fetishes, Consent & Negotiation, Dynamics & Roles and the marketplace
--     material facets (mat-*). Most are narrower variants of a parent entry and
--     are candidates for merging rather than for their own definition.
--   * The 26 "this tag is for ..." rows (news-pride, comedy, travel, ...):
--     facet descriptions with correct facts; rewriting them is a register
--     change already declined by 77000101100000.
--   * Duplicates spotted while reading and left for a merge pass:
--     sexuality-decriminalization / decriminalization-of-homosexuality,
--     sexually-transmitted-infection-sti-testing / sti-testing,
--     breeding-practices / breeding, refugee / refugee-status.

select set_config('app.actor', 'migration:99991797550008_glossary_description_audit', true);

-- ---------------------------------------------------------------------------
-- PART A -- summaries that say nothing or give an instruction.
-- ---------------------------------------------------------------------------

create temporary table _summary_fix (slug text primary key, old_text text not null, new_text text not null) on commit drop;
insert into _summary_fix (slug, old_text, new_text) values
  ('tuck', 'A term for tucking', 'Positioning the genitals for a flatter outline under clothing.'),
  ('design', 'Design', 'Design work, from fashion and costume to interiors and architecture.'),
  ('postal-worker', 'Postal worker', 'People who work for a postal service.'),
  ('right-to-own-property', 'Right to own property', 'The human right to own property and not to be arbitrarily deprived of it.'),
  ('sex-in-the-kitchen', 'Sex in the kitchen', 'Sex in the kitchen, for the novelty, the setting or domestic role play.'),
  ('bathroom-bills', 'Read the specific measure, its scope and its current status.', 'Measures restricting trans people''s access to toilets that match their gender.'),
  ('same-sex-adoption', 'Related reading: adoption', 'Adoption by same-sex couples or by LGBTQ+ people.'),
  ('gender-identity-disorder', 'Related gender-health terminology', 'Outdated diagnosis, replaced by gender dysphoria and gender incongruence.'),
  ('news-education', 'Related reading: Inclusive Education.', 'News about schools, universities and LGBTQ+ students and teachers.'),
  ('breeding-practices', 'Related guide', 'Erotic play centred on ejaculating inside a partner.');

update unified_tags t
set short_description = f.new_text
from _summary_fix f
where t.slug = f.slug and t.status = 'active'
  and btrim(t.short_description) = f.old_text;

-- breeding-practices: the description itself was only a pointer.
update unified_tags
set description = 'Erotic play centred on ejaculating inside a partner and the fantasy of insemination. The same practice as breeding.'
where slug = 'breeding-practices' and status = 'active' and btrim(description) = 'Related: Breeding.';

-- ---------------------------------------------------------------------------
-- PART B/C -- fill empty descriptions (and empty summaries) on 26 rows.
-- ---------------------------------------------------------------------------

create temporary table _desc_fill (slug text primary key, descr text not null, summ text not null) on commit drop;
insert into _desc_fill (slug, descr, summ) values
('gender-identity-disorder',
 'An outdated diagnostic term for the distress or incongruence some trans people experience, used in DSM-IV and ICD-10. DSM-5 replaced it with gender dysphoria in 2013, and ICD-11 replaced it with gender incongruence, which is no longer classified as a mental disorder.',
 'Outdated diagnosis, replaced by gender dysphoria and gender incongruence.'),
('news-education',
 'News about education: schools, universities, curricula, and LGBTQ+ students and teachers.',
 'News about schools, universities and LGBTQ+ students and teachers.'),
('bowling',
 'Bowling as a night out or a league sport, including LGBTQ+ bowling leagues.',
 'Bowling as a night out or an LGBTQ+ league sport.'),
('bdsm-fetish-subculture',
 'The communities, venues, events and etiquette built around BDSM and fetish, from leather and rubber scenes to munches and play parties.',
 'The scenes, venues and events built around BDSM and fetish.'),
('dungeon-monitor',
 'A volunteer or staff member who watches play at a party or dungeon, makes sure house rules are kept, and can stop a scene that has become unsafe or non-consensual.',
 'Someone who supervises play at a kink party or dungeon.'),
('event-organizer',
 'A person or group that plans and runs events such as parties, munches, workshops and community gatherings.',
 'A person or group that plans and runs events.'),
('capital-punishment-for-homosexuality',
 'Laws under which consensual same-sex sexual activity can be punished by death. In some countries the death penalty is certain under the law; in others it is possible but not legally certain.',
 'Laws allowing the death penalty for consensual same-sex sex.'),
('criminalization-of-homosexuality',
 'Laws that make consensual same-sex sexual activity a crime, with penalties from fines to long prison terms. Even rarely enforced laws are used for harassment, blackmail and arbitrary arrest.',
 'Laws that make consensual same-sex sex a crime.'),
('decriminalization-of-homosexuality',
 'The repeal or striking down of laws that make consensual same-sex sexual activity a crime. It removes criminal penalties but does not on its own protect against discrimination or recognise relationships.',
 'Repealing laws that made consensual same-sex sex a crime.'),
('sexuality-decriminalization',
 'Removing criminal penalties for consensual same-sex sexual activity; the same concept as decriminalization of homosexuality.',
 'Removing criminal penalties for consensual same-sex sex.'),
('freedom',
 'Freedom as a value and as a set of rights, including freedom of expression, assembly and movement, and the freedom to live openly.',
 'Freedom as a value and as a set of rights.'),
('freedom-of-opinion-and-expression',
 'The right to hold opinions and to seek, receive and share information and ideas, set out in Article 19 of the Universal Declaration of Human Rights. So-called propaganda laws restrict it for LGBTQ+ topics in several countries.',
 'The right to hold opinions and share information and ideas.'),
('legal',
 'Content about the law: legislation, court cases, legal rights and getting legal help.',
 'Laws, court cases, legal rights and legal help.'),
('legal-protection',
 'Protection given by law, such as anti-discrimination and hate-crime laws and access to courts and legal aid.',
 'Protection given by law, such as anti-discrimination rules.'),
('legal-recognition',
 'Official recognition by the state, most often of a person''s gender on documents or of a same-sex relationship through marriage or civil partnership.',
 'State recognition of a person''s gender or of a relationship.'),
('lgbtqia-refugee-rights',
 'The rights of LGBTQIA+ people who flee persecution. Persecution for sexual orientation or gender identity can be grounds for asylum under the 1951 Refugee Convention.',
 'The rights of LGBTQIA+ people seeking refuge from persecution.'),
('refugee',
 'A person who has fled their country because of a well-founded fear of persecution and cannot return, as defined in the 1951 Refugee Convention.',
 'Someone who has fled persecution and cannot return home.'),
('refugee-status',
 'The legal status given to a person recognised as a refugee. It protects them from being sent back to the country they fled and gives access to rights in the host country.',
 'The legal status given to a recognised refugee.'),
('same-sex-adoption',
 'Adoption of a child by a same-sex couple or an LGBTQ+ person, including joint adoption and second-parent (stepchild) adoption. Whether it is allowed varies by country.',
 'Adoption by same-sex couples or by LGBTQ+ people.'),
('anal-lube',
 'Lubricant for anal sex and play. The anus does not lubricate itself, so lube reduces friction and tearing. Water- and silicone-based lubes are safe with latex condoms; oil-based ones are not.',
 'Lubricant for anal sex; the anus does not lubricate itself.'),
('partner-treatment',
 'Treating the sexual partners of someone diagnosed with a bacterial STI, such as chlamydia or gonorrhoea, so the infection is not passed back. Some clinics can give medicine or a prescription for a partner directly.',
 'Treating sex partners after an STI diagnosis, to prevent reinfection.'),
('prep-adherence',
 'Taking PrEP as prescribed. Protection depends on enough of the drug being in the body at the time of exposure, so missed doses lower it, and on-demand schedules depend on taking the doses around sex at the right times.',
 'Taking PrEP as prescribed so it keeps protecting.'),
('seropositive',
 'Having a positive blood test for antibodies to an infection. Used on its own, it usually means HIV-positive.',
 'Testing positive for antibodies; usually means HIV-positive.'),
('sexually-transmitted-infection-sti-testing',
 'Testing for sexually transmitted infections; the same as STI testing.',
 'Testing for sexually transmitted infections.'),
('safer-use-supplies',
 'Equipment that lowers the risks of drug use, such as sterile needles and syringes, personal straws, foil, test kits and naloxone, often free from harm-reduction services.',
 'Equipment that makes drug use less risky.'),
('substance-dependence',
 'A state in which the body or mind has adapted to a substance, so that cutting down or stopping causes withdrawal or strong cravings. Dependence can exist without addiction, and stopping some substances, such as alcohol or GHB, needs medical support.',
 'Adaptation to a substance that makes stopping hard or dangerous.');

update unified_tags t
set description = f.descr,
    short_description = coalesce(nullif(btrim(t.short_description), ''), f.summ)
from _desc_fill f
where t.slug = f.slug and t.status = 'active'
  and coalesce(btrim(t.description), '') = '';

-- ---------------------------------------------------------------------------
-- POSTCONDITIONS (reached state).
-- ---------------------------------------------------------------------------

do $verify$
declare
  v_bad int;
begin
  -- A: no repaired row still carries its old non-definition.
  select count(*) into v_bad
  from _summary_fix f join unified_tags t on t.slug = f.slug
  where t.status = 'active' and btrim(t.short_description) = f.old_text;
  if v_bad <> 0 then
    raise exception 'postcondition A: % summary(ies) still say nothing', v_bad;
  end if;

  -- B: no filled row is left without a description or summary.
  select count(*) into v_bad
  from _desc_fill f join unified_tags t on t.slug = f.slug
  where t.status = 'active'
    and (coalesce(btrim(t.description), '') = '' or coalesce(btrim(t.short_description), '') = '');
  if v_bad <> 0 then
    raise exception 'postcondition B: % row(s) still without description or summary', v_bad;
  end if;

  -- C: the breeding-practices pointer is gone.
  select count(*) into v_bad
  from unified_tags where slug = 'breeding-practices' and status = 'active' and btrim(description) = 'Related: Breeding.';
  if v_bad <> 0 then
    raise exception 'postcondition C: breeding-practices still only points elsewhere';
  end if;

end
$verify$;
