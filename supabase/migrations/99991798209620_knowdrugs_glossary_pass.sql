-- KnowDrugs comparison pass (2026-12-25).
--
-- Sources compared against the knowledge base:
--   * https://knowdrugs.app/en/substances  -- 302 substance factsheets
--   * https://knowdrugs.app/en/emergency   -- 9 first-aid situations
-- Only the HEADWORD LISTS were used, as a signal for what is absent. No
-- KnowDrugs wording, dosage or duration figure is copied or translated; every
-- body below is our own.
--
-- MEASURED (slug + name + alias match, separators stripped):
--   * 302 substances -> 58 resolve to an active row, 25 to an approved alias,
--     219 to nothing. The 219 are overwhelmingly research-chemical codes
--     (46 synthetic cannabinoids, 15 fentanyl analogues, 10 nitazenes, 9
--     lysergamides, ~30 tryptamines/phenethylamines, ~20 arylcyclohexylamines
--     and cathinones). Named members of one chemical family are not glossary
--     concepts -- minting 219 one-line rows is how the "rope <animal>" cohort
--     happened -- so they are routed as approved `covers` aliases onto the
--     class row that already explains them (PART C). That is the pattern this
--     corpus already uses (25i-nbome -> nbomes, isotonitazene -> nitazenes,
--     2c-t-7 -> 2c-t-x).
--   * 9 emergency situations -> 8 already have an active, reviewed article:
--     cpr, recovery-position, overdose (+ naloxone), seizure, heatstroke,
--     serotonin-syndrome, bad-trip, psychosis / drug-induced-psychosis.
--     SHOCK has no row: `circulatory-collapse` describes fainting (syncope),
--     which is a different and far less dangerous thing.
--
-- VALIDATION, no write needed: the 58 matched substance rows were read; none
-- contradicts the source set. Thin-but-correct bodies (morphine 150 chars,
-- methylphenidate 156, modafinil 110) are left for a separate pass -- they are
-- human-reviewed and rewriting them is not a comparison finding.
--
-- CREATED (PART A, unpublished: seo_indexable=false, human_reviewed=false,
-- verification_status='unverified'): xylazine, gabapentin, pma-pmma,
-- levamisole, circulatory-shock. Xylazine and levamisole are adulterants a
-- reader meets without choosing to (opioid and cocaine supply); PMA/PMMA is
-- the deadliest thing sold as ecstasy; gabapentin is pregabalin's sibling and
-- the corpus carried only one half of the pair.
--
-- REFUSED as approved aliases (ordinary words or other meanings; an approved
-- alias is an auto-tagging rule): met, det, dpt, ept, pce, lsa, pma, pmma
-- (plexiglass), dob, doc, doi, dom, tranq, shock.
-- NOT mapped, deliberately: nootropics and supplements (piracetam family,
-- noopept, theanine, theacrine, melatonin, 5-HTP, adrafinil, bromantane),
-- prescription drugs with no class row here (quetiapine, clonidine,
-- benzydamine, tianeptine), local anaesthetics (lidocaine, procaine), and the
-- two "not identified" lab placeholders.

begin;

select set_config('app.actor', 'migration:99991798209620_knowdrugs_glossary_pass', true);

-- ---------------------------------------------------------------------------
-- PART A -- five missing concepts. category_id alone is enough: since
-- 50700101100000 both category triggers fire on INSERT and write the text
-- column and the primary junction row. publication_role has no default.
-- ---------------------------------------------------------------------------

create temporary table _new (
  slug text primary key, name text not null, descr text not null,
  shortd text not null, longd text not null
) on commit drop;

insert into _new (slug, name, descr, shortd, longd) values
('xylazine', 'Xylazine',
 'A veterinary sedative found mixed into illicit opioids. It deepens sedation, is not reversed by naloxone and causes severe skin wounds.',
 'Veterinary sedative found in the illicit opioid supply',
 '<p>Xylazine is a sedative used on animals and not approved for people. It is increasingly found mixed into heroin, fentanyl and other street opioids, first in North America, where it is called "tranq", and now also in parts of Europe. Most people who take it do not know it is there.</p><h2>Why it is dangerous</h2><p>Xylazine adds deep, long-lasting sedation to the effect of the opioid. Breathing and heart rate slow and blood pressure falls, and people can stay unconscious for hours, exposed to cold, injury and assault. Regular use causes deep skin wounds that can appear away from the injection site, heal slowly and can need surgery. Stopping after regular use can cause a severe withdrawal of its own.</p><h2>In an emergency</h2><p>Naloxone does not reverse xylazine, but give it anyway: an opioid is almost always present, and naloxone can restore breathing even if the person stays sedated. Call emergency services, support breathing as the dispatcher instructs and put someone who breathes normally in the recovery position. Xylazine test strips can show whether a sample contains it.</p>'),
('gabapentin', 'Gabapentin',
 'A prescription medicine for seizures and nerve pain. Combined with opioids or other depressants it can stop breathing.',
 'Prescription medicine for seizures and nerve pain',
 '<p>Gabapentin is a prescription medicine for epilepsy and nerve pain. Like its relative pregabalin, it is also used without a prescription for its calming and euphoric effects, often together with opioids, alcohol or other sedatives.</p><h2>Risks</h2><p>On its own gabapentin rarely causes life-threatening poisoning. Combined with opioids, alcohol, benzodiazepines or GHB/GBL it adds to the slowing of breathing, and that combination is a recognised cause of overdose deaths. Regular use leads to dependence. Stopping suddenly after regular use can cause anxiety, sleeplessness, sweating and, in some people, seizures, so reducing gradually with medical support is safer.</p>'),
('pma-pmma', 'PMA and PMMA',
 'Two amphetamine-like drugs sold as or mixed into ecstasy. They act slowly, overheat the body and are deadly at doses close to the ones taken.',
 'Deadly drugs sold as ecstasy',
 '<p>PMA (para-methoxyamphetamine) and PMMA (para-methoxymethamphetamine) are synthetic drugs chemically related to MDMA. They have been found in pills and powders sold as ecstasy, and have caused clusters of deaths in several countries.</p><h2>Why they are dangerous</h2><p>They take longer to act than MDMA and feel weaker, which leads people to take more while the first dose is still building. They raise body temperature sharply, and the amount that causes severe overheating is close to the amount people take. Combined with MDMA or with medicines that affect serotonin, they can also cause serotonin syndrome.</p><h2>Warning signs and testing</h2><p>A pill that seems to do little after an hour is a reason not to take more. Overheating, confusion, muscle rigidity or seizures need emergency help and active cooling. Drug checking services can identify PMA and PMMA; home reagent tests can give a hint but do not exclude them.</p>'),
('levamisole', 'Levamisole',
 'A deworming medicine widely used to cut cocaine. It can destroy white blood cells and damage blood vessels in the skin.',
 'Deworming medicine used as a cocaine cutting agent',
 '<p>Levamisole is a medicine against parasitic worms, now used mainly in animals. It is one of the most common substances added to street cocaine, and a large share of cocaine samples tested in Europe and North America contain it.</p><h2>Risks</h2><p>Levamisole can wipe out the white blood cells that fight infection (agranulocytosis). The first signs are fever, sore throat, mouth ulcers or an infection that does not go away. It can also inflame small blood vessels, causing painful purple patches and dead skin, often on the ears, nose and cheeks. Anyone who uses cocaine and gets these symptoms should see a doctor and mention the cocaine use, because a simple blood test shows the problem. Drug checking can show whether a sample contains levamisole.</p>'),
('circulatory-shock', 'Circulatory Shock',
 'A life-threatening state in which blood circulation can no longer supply the organs. Pale, cold, sweaty skin with a fast weak pulse needs emergency help.',
 'Life-threatening failure of blood circulation',
 '<p>Circulatory shock is a medical emergency in which the blood circulation fails to deliver enough oxygen to the organs. Causes include heavy bleeding, a severe allergic reaction (anaphylaxis), serious infection, heart problems, severe overheating and fluid loss from vomiting or diarrhoea. It is different from emotional shock and from a brief faint.</p><h2>Signs</h2><p>Pale or grey, cold and clammy skin, a fast and weak pulse, fast shallow breathing, dizziness, thirst, nausea, anxiety and growing confusion or drowsiness.</p><h2>What to do</h2><p>Call emergency services. Lay the person down and, if there is no injury to the legs or hips, raise their legs. Treat the cause where you can: stop bleeding with firm pressure, and use an adrenaline auto-injector for anaphylaxis if one is available. Keep them warm, give nothing to eat or drink, and stay with them. If they become unresponsive, check breathing and follow the dispatcher''s instructions on the recovery position or CPR.</p>');

insert into public.unified_tags (
  name, slug, description, short_description, long_description,
  category_id, entity_kind, publication_role,
  is_adult, is_sensitive, status, seo_indexable, human_reviewed,
  verification_status, usage_count
)
select n.name, n.slug, n.descr, n.shortd, n.longd,
       c.id, 'concept', 'article',
       false, true, 'active', false, false, 'unverified', 0
from _new n
cross join tag_categories c
where c.slug = 'substances-harm-reduction'
  and not exists (select 1 from unified_tags t where t.slug = n.slug)
  and not exists (select 1 from tag_aliases a where a.alias_slug = n.slug);

-- ---------------------------------------------------------------------------
-- PART B -- drug-emergency was a 284-character stub. Append a section that
-- routes each common situation to the article that explains it. Plain text,
-- matching the existing body. Appended, never rewritten; guarded.
-- ---------------------------------------------------------------------------

update unified_tags
set long_description = long_description || '

Which first aid applies depends on what you see. Unresponsive and not breathing normally, or only gasping: start CPR. Unresponsive but breathing normally: the recovery position, and keep checking the breathing. Very slow breathing and tiny pupils: suspect an opioid overdose and give naloxone if you have it. A seizure: clear the space around them, protect the head, put nothing in the mouth and time it. Very hot and confused: heatstroke, or with shaking and twitching serotonin syndrome; cool them actively while help comes. Pale, cold and sweaty with a racing pulse: circulatory shock. Panic and fear: stay calm, move them somewhere quiet and stay with them. Paranoia or hallucinations that do not settle: drug-induced psychosis, which needs medical help.'
where slug = 'drug-emergency' and status = 'active'
  and long_description is not null
  and long_description not ilike '%Which first aid applies%';

-- ---------------------------------------------------------------------------
-- PART C -- aliases. Approved, because display, auto-tagging and the search
-- bridge are approved-only. `covers` = a narrower member routed to the class
-- row that explains it. Guarded against shadowing any existing slug or alias.
-- ---------------------------------------------------------------------------

create temporary table _al (
  alias_slug text primary key, alias_name text not null,
  canonical text not null, atype text not null
) on commit drop;

insert into _al (alias_slug, alias_name, canonical, atype)
select s, upper(s), 'synthetic-cannabinoids', 'covers' from unnest(array[
  '4f-apinaca','4f-mdmb-bica','4f-mdmb-binaca','4f-mdmb-pinaca','5f-ab-pinaca','5f-adbica',
  '5f-akb48','5f-cumyl-pinaca','5f-mdmb-binaca','5f-mdmb-pica','5f-mdmb-pinaca','5f-pb-22',
  'ab-chminaca','ab-fubinaca','ab-pinaca','adb-4en-pinaca','adb-5en-hexinaca','adb-5f-butinaca',
  'adb-binaca','adb-butinaca','adb-fubinaca','adb-hexinaca','adb-pinaca','am-694','amb-fubinaca',
  'apica','cp-47-497','cumyl-4cn-binaca','cumyl-ch-megaclone','cumyl-pinaca','edmb-4en-pinaca',
  'edmb-pinaca','jwh-018','jwh-073','jwh-081','jwh-210','jwh-359','mdmb-3en-butinaca',
  'mdmb-4en-pica','mdmb-4en-pinaca','mdmb-butinaca','mdmb-fubthinaca','mdmb-pinaca','mmb-fubica',
  'thj-018','ur-144']) s
union all select s, initcap(s), 'nitazenes', 'covers' from unnest(array[
  'etodesnitazene','etonitazene','etonitazepipne','etonitazepyne','flunitazene','metodesnitazene',
  'n-desethyl-etonitazene','n-desethyl-isotonitazene','n-pyrrolidino-protonitazene','protonitazene']) s
union all select s, initcap(s), 'fentanyl', 'covers' from unnest(array[
  '4-fluorofentanyl','4-fluoroisobutyrylfentanyl','acetylfentanyl','butyrfentanyl','carfentanil',
  'cyclopentyl-fentanyl','cyclopropylfentanyl','furanylfentanyl','methoxyacetylfentanyl',
  'para-chlorofentanyl','para-fluoroacetylfentanyl','para-fluorobutyrylfentanyl','phenyl-fentanyl',
  'sufentanil','valerylfentanyl']) s
union all select s, initcap(s), 'opioids', 'covers' from unnest(array[
  'dihydrocodeine','ethylmorphine','oxymorphone','tapentadol','u-47700']) s
union all select s, upper(s), 'nbomes', 'covers' from unnest(array[
  '25d-nbome','25n-nbome','25b-nboh','25c-nboh','25i-nboh']) s
union all select s, upper(s), 'lsd', 'covers' from unnest(array[
  '1cp-lsd','1p-lsd','al-lad','ald-52','eth-lad','1p-eth-lad','pro-lad','lsz','lsm-775']) s
union all select s, upper(s), 'psychedelics', 'covers' from unnest(array[
  '4-aco-det','4-aco-dipt','4-aco-dmt','4-aco-met','4-aco-mipt','4-ho-det','4-ho-dipt','4-ho-dpt',
  '4-ho-ept','4-ho-met','4-ho-mipt','4-ho-mpt','5-meo-dalt','5-meo-dibf','mipt','dipt',
  '2c-c','2c-d','2c-e','2c-p','2c-b-fly','3c-e','tma-2','tma-6']) s
union all select s, initcap(s), 'psychedelics', 'covers' from unnest(array[
  'bromo-dragonfly','escaline','proscaline','allylescaline','methallylescaline']) s
union all select s, initcap(s), 'dissociatives', 'covers' from unnest(array[
  '2-fluorodeschloroketamine','deschloroketamine','3-ho-pce','3-ho-pcp','3-meo-pce','3-meo-pcmo',
  '3-meo-pcp','4-meo-pcp','o-pce','diphenidine','ephenidine','methoxphenidine','2-fdck']) s
union all select s, initcap(s), 'cathinones', 'covers' from unnest(array[
  '3-mec','4-mec','alpha-php','alpha-pvp','butylone','dipentylone','eth-cat','ethylone','eutylone',
  'hexedrone','mdpv','mexedrone','n-ethylpentylone','pentedrone']) s
union all select s, initcap(s), 'benzodiazepines', 'covers' from unnest(array[
  'bromazolam','clonazepam','clonazolam','deschloroetizolam','diclazepam','flubromazepam',
  'flubromazolam','metizolam','nifoxipam','pyrazolam','temazepam']) s
union all select s, initcap(s), 'barbiturates', 'covers' from unnest(array[
  'pentobarbital','phenobarbital','secobarbital']) s
union all select s, initcap(s), 'depressants', 'covers' from unnest(array[
  'methaqualone','carisoprodol','phenibut','zopiclone']) s
union all select s, initcap(s), 'stimulants', 'covers' from unnest(array[
  '2-fa','3-fa','2-fma','3-fma','4-fma','2-fea','3-fea','3-fpm','3-4-ctmp','4f-mph','4f-eph',
  'ethylphenidate','isopropylphenidate','desoxypipradrol','dichloropane','methiopropamine',
  'propylhexedrine','prolintane']) s
union all select s, initcap(s), 'new-psychoactive-substances', 'covers' from unnest(array[
  '5-apb','5-mapb','6-apdb','mdai','nm-2-ai','mcpp']) s
union all values
  ('lisdexamfetamine', 'Lisdexamfetamine', 'dexamphetamine', 'covers'),
  ('o-desmethyltramadol', 'O-Desmethyltramadol', 'tramadol', 'covers'),
  ('datura', 'Datura', 'deliriants', 'covers'),
  ('ergine', 'Ergine', 'hawaiian-baby-woodrose', 'covers'),
  ('hydromorphone', 'Hydromorphone', 'dilaudid', 'synonym'),
  ('pethidine', 'Pethidine', 'demerol', 'synonym'),
  ('meperidine', 'Meperidine', 'demerol', 'synonym'),
  ('synthetic-cannabinoid', 'Synthetic Cannabinoid', 'synthetic-cannabinoids', 'plural'),
  ('para-methoxyamphetamine', 'Para-Methoxyamphetamine', 'pma-pmma', 'covers'),
  ('para-methoxymethamphetamine', 'Para-Methoxymethamphetamine', 'pma-pmma', 'covers'),
  ('opioid-overdose', 'Opioid Overdose', 'overdose', 'covers'),
  ('heat-stroke', 'Heat Stroke', 'heatstroke', 'spelling_variant');

insert into tag_aliases (canonical_tag_id, alias_name, alias_slug, alias_type, review_status)
select t.id, a.alias_name, a.alias_slug, a.atype, 'approved'
from _al a
join unified_tags t on t.slug = a.canonical and t.status = 'active'
where not exists (select 1 from tag_aliases x where x.alias_slug = a.alias_slug)
  and not exists (select 1 from unified_tags u where u.slug = a.alias_slug and u.status <> 'merged');

-- dextropropoxyphene is the full name of what `propoxyphene` describes
update tag_aliases set review_status = 'approved', alias_type = 'synonym'
where alias_slug = 'dextropropoxyphene' and review_status = 'auto'
  and canonical_tag_id = (select id from unified_tags where slug = 'propoxyphene' and status = 'active');

-- ---------------------------------------------------------------------------
-- Postconditions. Soft on preconditions, hard on the end state.
-- ---------------------------------------------------------------------------
do $verify$
declare v int;
begin
  -- every created row that exists is unpublished and on all three category
  -- representations (a missing category would leave it uncategorised)
  select count(*) into v from unified_tags t
   where t.slug in ('xylazine','gabapentin','pma-pmma','levamisole','circulatory-shock')
     and t.status = 'active'
     and (t.seo_indexable
          or t.category is distinct from (select name from tag_categories where id = t.category_id)
          or not exists (select 1 from tag_category_assignments a
                          where a.tag_id = t.id and a.is_primary and a.category_id = t.category_id));
  if v <> 0 then raise exception 'P1 failed: % created rows published or not fully categorised', v; end if;

  select count(*) into v from unified_tags
   where slug in ('xylazine','gabapentin','pma-pmma','levamisole','circulatory-shock')
     and status = 'active' and length(long_description) > 400;
  -- CI replays onto a schema-only database where the category row is absent
  -- and nothing can be inserted; only assert where the insert was possible.
  if v <> 5 and exists (select 1 from tag_categories where slug = 'substances-harm-reduction') then raise exception 'P2 failed: % of 5 new concepts present with a body', v; end if;

  -- an alias this file could add is present and approved
  select count(*) into v from _al n
    join unified_tags c on c.slug = n.canonical and c.status = 'active'
   where not exists (select 1 from unified_tags u where u.slug = n.alias_slug and u.status <> 'merged')
     and not exists (select 1 from tag_aliases a where a.alias_slug = n.alias_slug and a.review_status = 'approved');
  if v <> 0 then raise exception 'P3 failed: % addable aliases missing or not approved', v; end if;

  -- refused ordinary words were not approved by this file
  select count(*) into v from tag_aliases a
   join unified_tags t on t.id = a.canonical_tag_id
   where a.alias_slug in ('met','det','dpt','ept','pce','lsa','pma','pmma','dob','tranq','shock')
     and a.review_status = 'approved'
     and t.slug in ('psychedelics','dissociatives','hawaiian-baby-woodrose','pma-pmma','xylazine','circulatory-shock');
  if v <> 0 then raise exception 'P4 failed: a refused ordinary-word alias is approved'; end if;

  select count(*) into v from unified_tags
   where slug = 'drug-emergency' and status = 'active'
     and (select count(*) from regexp_matches(long_description, 'Which first aid applies', 'g')) <> 1;
  if v <> 0 then raise exception 'P5 failed: drug-emergency section missing or duplicated'; end if;
end
$verify$;

commit;
