-- Hein & Fiete / DAH comparison pass: chemsex first aid, anal health, STI pages.
--
-- Compared `unified_tags` against three German sources from the Deutsche
-- Aidshilfe network:
--   * heinfiete.de (Prävention e.V. / Hein & Fiete, Hamburg): 79 pages, the
--     "Sex & Fetische" practice pages, the ChemSex substance and safer-use
--     pages, and the PrEP / PEP / test / HIV / STI pages.
--   * "Chemsex Erste Hilfe" (David Stuart and Ignacio Labayen De Inza, German
--     translation by Deutsche Aidshilfe 2019), 20 pages.
--   * "POSCHÜRE" (Mancheck Berlin, Hein & Fiete Hamburg, Checkpoint Köln, AG36
--     Frankfurt, Sub München), 84 pages: anatomy, "Anale Freuden A-Z" and
--     "Analalarm A-Z".
-- No wording is copied or translated. The sources were used to find what the
-- corpus is missing and which facts an existing row leaves out; every text
-- below is written for this platform.
--
-- RESULT OF THE COMPARISON.
-- Coverage of the practice and substance vocabulary was already near-complete:
-- every heinfiete practice page and all six substance pages resolve to a live
-- tag or an approved alias (ghb, mephedrone + 4-MMC/Meph, methamphetamine +
-- Tina, ketamine + Keta/Special K, cocaine, amphetamine, doxy-pep, prep, pep,
-- u-equals-u, pubic-lice-crabs, scabies, shigella, mpox, ...). The existing
-- prose of those rows was read against the sources and contains no factual
-- error; on several points it is MORE current than the sources, which is why
-- some source claims are deliberately NOT adopted:
--   * heinfiete's PrEP pages ("Stand Juni 2020") say only daily dosing is
--     approved in Germany. Still true as approval status, but stated below as
--     "off-label in some countries, including Germany", not as a refusal.
--   * the heinfiete self-test page calls a non-reactive result "100% sicher".
--     Not adopted: a self-test only covers the period up to its window.
--   * the heinfiete anal-sex page frames treatment as "lower viral load, lower
--     risk". The corpus already states U=U, which is the current evidence.
--   * the POSCHÜRE gives anal-cancer risk multipliers (35-40x, ~90x with HIV)
--     from an older evidence base. Not adopted as numbers; the rows say
--     "considerably more common" and "highest with HIV".
--
-- WHAT IS DONE:
--   PART A  13 rows created: the anal-health conditions of the POSCHÜRE's
--           "Analalarm" section that the corpus did not hold (fissure,
--           abscess, fistula, hemorrhoids, perianal hematoma, skin tags,
--           anal itching, anal cancer, prostatitis, prostate cancer, rectal
--           foreign body) and the two intestinal parasites of heinfiete's
--           "Darmparasiten" page (giardiasis, amoebiasis). The corpus held
--           proctitis, anal-cancer-screening, BPH and the PSA test without the
--           conditions they exist for.
--   PART B  16 approved aliases (spelling variants, clinical synonyms, the
--           German names the sources use, and the on-demand PrEP names).
--   PART C  8 existing rows gain one source-grounded section each, appended,
--           never rewritten: g-hole, cathinones, methamphetamine, mephedrone,
--           drug-induced-psychosis, safer-injecting, doxy-pep, prep.
--   PART D  `enemas` (active, empty description) gets a description.
--
-- WHAT IS DELIBERATELY NOT DONE, named so the next pass does not re-propose it:
--   * Duplicate clusters were found and left for a merge pass, because a merge
--     is a decision about which page survives (several were merged since, in
--     99991797550007_glossary_duplicate_merges): cock-and-ball-torture /
--     cock-ball-torture-cbt; sadomasochism / algolagnia; chastity /
--     chastity-cage / chastity-device; piss-play / golden-shower / urophilia;
--     enema-play / enemas / douching; herpes / genital-herpes /
--     herpes-simplex-virus.
--   * `Affenpocken` is NOT aliased onto mpox: it is the name WHO retired.
--   * `Piles` is NOT aliased onto hemorrhoids: an approved alias is also an
--     auto-tagging rule, and "piles" is an ordinary English word.
--   * `Gonorrhoea` stays rejected on gonorrhea: someone rejected it, and
--     reversing a human review decision is not this pass's call.
--   * Oil & mud play, the hanky colour table (an image on the source page) and
--     the Hamburg counselling directories are not glossary concepts.
--   * `self-test` is a provider facet ("Provider offers HIV self-tests"), not a
--     glossary entry, so no body is written onto it.
--
-- New rows are created UNPUBLISHED: publication_role = 'utility',
-- seo_indexable = false, human_reviewed = true. 'article' was tried and is not
-- reachable from a migration, by design: enforce_tag_publication_role() demotes
-- an article to utility while prose_reviewed_at is NULL or a required
-- authoritative source is not complete (the correctness-first gate, measured in
-- the prod dry run). Stamping prose_reviewed_at here would claim a human review
-- that has not happened, so the rows stay utility until an editor reviews the
-- prose and the sources, and promotes them. All three category representations are set by hand,
-- because neither category trigger fires on INSERT. `publication_role` is set
-- explicitly: it has no default, and a NULL makes validate_tag_entity_target()
-- raise about entity redirects.

select set_config('app.actor', 'migration:heinfiete_chemsex_anal_health_glossary_pass', true);

-- ---------------------------------------------------------------------------
-- PART A -- creations
-- ---------------------------------------------------------------------------

create temporary table _hf_new (
  slug text primary key, name text not null, cat text not null,
  descr text not null, summ text not null, body text not null
) on commit drop;

insert into _hf_new (slug, name, cat, descr, summ, body) values
('anal-fissure','Anal Fissure','physical-reproductive',
 'A small tear in the lining of the anal canal, often from overstretching during sex, hard stools or long-lasting diarrhoea. It causes sharp pain during and after a bowel movement, often with bright red blood on the toilet paper.',
 'A tear in the lining of the anal canal; sharp pain and bright red blood.',
 '<p>An anal fissure is a tear in the skin of the anal canal. Overstretching is a common cause: large toys, fisting, or anal sex when the receptive partner cannot relax. Straining with constipation and prolonged diarrhoea can cause one too. The typical sign is a sharp, burning pain during a bowel movement that can last for hours, often with streaks of bright red blood.</p><h2>Healing</h2><p>Most fresh fissures heal within a few weeks with soft stools (fibre and enough fluid), warm sitz baths and treatments a doctor can prescribe to relax the sphincter. Pain makes the sphincter spasm, which slows healing, so seeing a doctor is better than waiting. A fissure that does not heal can become chronic or lead to a fistula. Pause anal play until it has healed: an open tear is also an easier way in for HIV and other infections.</p>'),
('anal-abscess','Anal Abscess','physical-reproductive',
 'A pocket of pus near the anus, usually from an infected gland at the edge of the anal canal. It causes a red, swollen, throbbing lump that hurts more when sitting or passing stool, and it needs to be drained by a doctor.',
 'A pus-filled pocket near the anus; needs drainage by a doctor.',
 '<p>An anal abscess forms when bacteria infect one of the small glands where the skin meets the lining of the anal canal. The area becomes red and swollen, with a throbbing pain that gets worse with bowel movements; fever can follow.</p><h2>Treatment</h2><p>An abscess does not reliably heal with antibiotics alone. It needs to be opened and drained, which also lowers the chance of an anal fistula forming. Fever, spreading redness or severe pain are reasons to seek care the same day.</p>'),
('anal-fistula','Anal Fistula','physical-reproductive',
 'An abnormal channel between the inside of the anal canal and the skin, usually left behind by an abscess. It can leak pus and cause recurring irritation, and it needs surgical treatment by a specialist.',
 'A channel from the anal canal to the skin, usually after an abscess.',
 '<p>An anal fistula usually starts with an abscess: the pus forces a path through the tissue, and that tract remains. Some run through the sphincter muscles, which is why their treatment matters for continence. Signs include pus or blood on underwear, recurring itching or soreness, and a small opening near the anus.</p><h2>Treatment</h2><p>Fistulas rarely close on their own and are treated surgically, ideally by a proctologist experienced with fistulas that involve the sphincter. Healing takes time and follow-up, and careful hygiene matters while the wound closes. A fistula can also be a sign of Crohn''s disease, which a clinician may want to rule out.</p>'),
('hemorrhoids','Hemorrhoids','physical-reproductive',
 'Cushions of blood vessels inside the anal canal that everyone has and that help seal it. They cause symptoms only when they swell, typically painless bright red bleeding or a lump that comes out during a bowel movement. Anal sex does not cause them.',
 'Swollen vascular cushions in the anal canal; usually painless bleeding.',
 '<p>Everyone has hemorrhoids: they are cushions of blood vessels in the lining of the lower rectum that help keep the anus closed. "Having hemorrhoids" means these cushions have become enlarged, usually from straining, constipation, long sitting, pregnancy or weak connective tissue. Early on they cause painless bright red blood on the toilet paper; later they can slip out during a bowel movement and may need pushing back. Leaking mucus can cause itching.</p><h2>Hemorrhoids and anal sex</h2><p>Anal sex does not cause hemorrhoids. If they are already enlarged and bleeding, get them treated first, since sex can aggravate them, and bleeding tissue makes infections easier to pass on. Treatment ranges from fibre and creams to banding or surgery, depending on the stage. Have bleeding checked by a doctor at least once, because other conditions, including cancer, can bleed in the same way.</p>'),
('perianal-hematoma','Perianal Hematoma','physical-reproductive',
 'A painful blood clot under the skin at the edge of the anus, from a small vein that has burst. Often mistaken for hemorrhoids, it usually settles on its own within days to weeks.',
 'A painful clot at the edge of the anus; often mistaken for hemorrhoids.',
 '<p>A perianal hematoma, also called an anal thrombosis, is a small bruise-like clot that forms when a vein just outside the anus bursts. It appears suddenly as a tense, bluish, painful lump. Straining, heavy lifting, long cycling or sitting, and rough anal sex can trigger it. Unlike hemorrhoids, it sits outside the anus, hurts, and does not usually bleed.</p><h2>What helps</h2><p>The first two to three days are usually the most painful. Cooling, painkillers and soft stools help, and the clot is reabsorbed over the following days to weeks. A doctor can drain it if the pain is severe, especially early on, or if it bursts or becomes inflamed.</p>'),
('anal-skin-tags','Anal Skin Tags','physical-reproductive',
 'Small, painless flaps of skin around the anus. They are harmless, often appear for no clear reason or after a fissure or clot, and do not swell when straining, which is how they differ from hemorrhoids.',
 'Harmless flaps of skin around the anus.',
 '<p>Anal skin tags are folds of skin at the anal opening. Most appear without an obvious cause; some are left behind by a healed fissure or perianal hematoma. They are not blood vessels and do not swell with straining, which distinguishes them from hemorrhoids.</p><h2>When to remove them</h2><p>Have a new lump checked once to confirm what it is. Large tags can make cleaning harder and lead to itching or eczema. If they bother you for that reason, or during sex, they can be removed under local anaesthetic.</p>'),
('anal-itching','Anal Itching','physical-reproductive',
 'Itching around the anus, known medically as pruritus ani. Causes range from eczema, hemorrhoids, fissures and warts to fungal infections, scabies, worms, sweating, tight underwear and over-washing.',
 'Itching around the anus; many causes, from eczema to worms.',
 '<p>Anal itching is a symptom rather than a condition, and its causes vary: eczema, hemorrhoids, fissures, genital warts, herpes, fungal infections, scabies, threadworms, psoriasis, sweating, tight underwear, and too much washing or scented products. Scratching damages the skin further and keeps the cycle going.</p><h2>What helps</h2><p>Clean gently with water and soft unscented paper, skip wet wipes and fragranced soaps, and keep the area dry. A low-strength hydrocortisone cream from a pharmacy can calm irritation for a short time. See a doctor if it lasts more than three to four weeks, bleeds, or comes with lumps or discharge.</p>'),
('anal-cancer','Anal Cancer','sexual-health',
 'Cancer of the anal canal, most often caused by long-term infection with high-risk types of HPV. Rare in the general population, it is considerably more common in gay and bisexual men and most common in people living with HIV, which is why regular checks are recommended for them.',
 'Cancer of the anal canal, mostly HPV-related; higher risk with HIV.',
 '<p>Anal cancer develops in the anal canal and is usually preceded by precancerous changes caused by persistent high-risk HPV. Bleeding, itching, discharge, pain or a lump are also common with harmless conditions, which is exactly why they should be examined rather than assumed to be hemorrhoids.</p><h2>Prevention and checks</h2><p>HPV vaccination lowers the risk. People living with HIV, and gay and bisexual men more broadly, are at higher risk. A yearly visual and digital anal examination is commonly recommended for people living with HIV, and some services offer anal cytology or high-resolution anoscopy to find precancerous changes early. Found early, anal cancer is usually treatable.</p>'),
('prostatitis','Prostatitis','physical-reproductive',
 'Inflammation of the prostate, acute or chronic. Acute prostatitis brings fever, chills and pain at the base of the penis, in the perineum or on ejaculation; bacterial forms are treated with antibiotics.',
 'Inflammation of the prostate, acute or chronic.',
 '<p>Prostatitis is inflammation of the prostate gland. The acute form comes on quickly with fever, chills, pain in the pelvis, perineum or at the base of the penis, painful urination, and pain during erection or ejaculation; it needs prompt medical care. Chronic prostatitis causes milder, lasting pelvic pain and can be hard to treat.</p><h2>Causes</h2><p>Bacterial prostatitis often spreads from the urinary tract. Gut bacteria such as E. coli are the usual cause, and gonorrhoea or chlamydia are possible ones, so STI testing is part of the work-up when sexual exposure is possible. Trans women and anyone else with a prostate can be affected.</p>'),
('prostate-cancer','Prostate Cancer','physical-reproductive',
 'The most common cancer in people with a prostate, usually slow-growing and rare before 50. Early stages rarely cause symptoms, so screening is worth discussing with a doctor from middle age.',
 'A common, often slow-growing cancer of the prostate.',
 '<p>Prostate cancer usually starts in the outer part of the gland and grows slowly, so it seldom causes symptoms early. Later signs can include difficulty urinating, blood in urine or semen, pain on ejaculation, back or pelvic pain, and erection problems. Any of these warrants a prompt check.</p><h2>Screening and who it affects</h2><p>Screening with a PSA blood test, sometimes with an examination, finds many cancers early, when treatment is most successful. The benefits and drawbacks of screening are worth discussing with a doctor from around 45 to 50. Trans women keep their prostate after gender-affirming surgery and can still develop prostate cancer, including on hormone therapy, which lowers PSA values and makes results harder to read.</p>'),
('rectal-foreign-body','Rectal Foreign Body','physical-reproductive',
 'An object, often a toy, that has slipped into the rectum and cannot be retrieved. It is common, and emergency departments deal with it routinely.',
 'A toy or object stuck in the rectum; common and treatable.',
 '<p>Toys without a flared base, and objects not made for anal use, can slip into the rectum. Tension, fear and the after-effects of drugs make it harder to relax enough to pass it. Do not use an enema, which can push the object further in, and do not dig for it, which can tear the lining.</p><h2>When to go to hospital</h2><p>Sometimes the object comes out with gentle pushing within an hour or two. If it does not, go to an emergency department; GP surgeries often lack the equipment. Go immediately with abdominal pain, rectal bleeding, nausea or fever, or if the object is breakable or sharp: a perforated bowel is dangerous. It happens more often than people think, and staff have seen it before.</p>'),
('giardiasis','Giardiasis','sexual-health',
 'A gut infection with the parasite Giardia (formerly called Lamblia). It spreads faecal-orally, including through rimming, fingering and shared toys, and causes diarrhoea, cramps and bloating; it is treated with specific medicines.',
 'A gut parasite infection spread faecal-orally, including during sex.',
 '<p>Giardiasis is caused by Giardia, a microscopic parasite. Besides contaminated water and food, it passes on during sex through oral-anal contact, fingers and toys, and outbreaks have been described around saunas, darkrooms and sex parties. Symptoms include watery diarrhoea, cramps, bloating and greasy stools, sometimes lasting weeks; some people have none.</p><h2>Diagnosis and prevention</h2><p>A stool test confirms it, and specific medicines clear it within days. Over-the-counter anti-diarrhoeals only prolong it. Wash hands and toys after anal play, use a barrier for rimming, and do not share opened lube.</p>'),
('amoebiasis','Amoebiasis','sexual-health',
 'An intestinal infection with the parasite Entamoeba histolytica, spread faecal-orally, including through oral-anal sex. It can cause bloody diarrhoea (amoebic dysentery) and, rarely, liver abscesses.',
 'An intestinal parasite infection that can cause bloody diarrhoea.',
 '<p>Amoebiasis is caused by the amoeba Entamoeba histolytica. It is common in regions with poor sanitation and also spreads sexually through oral-anal contact, fingers and toys. Many infections are silent; others cause diarrhoea with blood or mucus, abdominal pain and fever, and rarely the parasite reaches the liver.</p><h2>Diagnosis and prevention</h2><p>Stool tests identify it, and treatment uses specific antiparasitic medicines, so tell the clinician about sexual exposure as well as travel. Barriers for rimming, washing hands and toys, and not sharing lube reduce the risk.</p>');

insert into unified_tags (
  name, slug, description, short_description, long_description, category_id, category,
  status, seo_indexable, human_reviewed, is_adult, is_sensitive, usage_count,
  publication_role
)
select n.name, n.slug, n.descr, n.summ, n.body, c.id, c.name,
       'active', false, true, false, false, 0,
       'utility'
from _hf_new n
join tag_categories c on c.slug = n.cat
where not exists (select 1 from unified_tags t where t.slug = n.slug)
  and not exists (select 1 from tag_aliases a where a.alias_slug = n.slug);

insert into tag_category_assignments (tag_id, category_id, is_primary)
select t.id, c.id, true
from _hf_new n
join unified_tags t on t.slug = n.slug
join tag_categories c on c.slug = n.cat
where not exists (
  select 1 from tag_category_assignments x where x.tag_id = t.id and x.is_primary
);

-- ---------------------------------------------------------------------------
-- PART B -- aliases. alias_slug is computed by public.normalize_tag_slug() so it
-- matches what the rest of the system derives from the name (umlauts are
-- transliterated, not dropped). Approved: display, auto-tagging and the search
-- bridge are all approved-only.
-- ---------------------------------------------------------------------------

create temporary table _hf_alias (
  alias_name text primary key, canonical text not null, atype text not null
) on commit drop;

insert into _hf_alias (alias_name, canonical, atype) values
  ('Haemorrhoids','hemorrhoids','spelling_variant'),
  ('Hämorrhoiden','hemorrhoids','multilingual'),
  ('Perianal Haematoma','perianal-hematoma','spelling_variant'),
  ('Anal Thrombosis','perianal-hematoma','synonym'),
  ('Pruritus Ani','anal-itching','synonym'),
  ('Anal Carcinoma','anal-cancer','synonym'),
  ('Prostate Carcinoma','prostate-cancer','synonym'),
  ('Lambliasis','giardiasis','synonym'),
  ('Amebiasis','amoebiasis','spelling_variant'),
  ('Amoebic Dysentery','amoebiasis','covers'),
  ('On-Demand PrEP','prep','covers'),
  ('Event-Based PrEP','prep','covers'),
  ('2-1-1 PrEP','prep','covers'),
  ('Krätze','scabies','multilingual'),
  ('Filzläuse','pubic-lice-crabs','multilingual'),
  ('Shigellose','shigella','multilingual');

insert into tag_aliases (canonical_tag_id, alias_name, alias_slug, alias_type, review_status)
select t.id, a.alias_name, public.normalize_tag_slug(a.alias_name), a.atype, 'approved'
from _hf_alias a
join unified_tags t on t.slug = a.canonical and t.status = 'active'
where not exists (select 1 from tag_aliases x where x.alias_slug = public.normalize_tag_slug(a.alias_name))
  and not exists (select 1 from unified_tags u where u.slug = public.normalize_tag_slug(a.alias_name))
  and not exists (select 1 from unified_tags u where lower(u.name) = lower(a.alias_name));

-- ---------------------------------------------------------------------------
-- PART C -- one section appended to each of eight existing rows. The existing
-- text is kept byte-identical: each UPDATE concatenates and is guarded on the
-- section heading being absent, so a re-run or a concurrent hand edit that
-- already added it is a no-op.
-- ---------------------------------------------------------------------------

update unified_tags set long_description = long_description ||
 '<h2>Helping someone in G-sleep</h2><p>Breathing can stop at any point during G-sleep, sometimes with no warning; snoring or irregular breathing can be a sign. Check whether the person responds to a firm shake or to a squeeze of the muscle between neck and shoulder. If they do not wake, or take fewer than eight breaths a minute, call an ambulance, put them in the recovery position and stay with them. Most deaths in chemsex settings happen during G-sleep, and earlier episodes that ended well are no guarantee for the next one, so a person who can be woken should be kept awake and watched.</p><p>Do not make them vomit, do not give a stimulant to wake them up, and do not pour drinks into someone who is not fully conscious. Each of these makes the situation worse.</p>'
where slug = 'g-hole' and status = 'active' and long_description is not null
  and long_description not ilike '%Helping someone in G-sleep%';

update unified_tags set long_description = long_description ||
 '<h2>Heart conditions</h2><p>Synthetic cathinones narrow blood vessels and make blood more likely to clot, and heart attacks are reported after their use. People with a heart condition should not take them. Call an ambulance for pressure or tightness in the chest; pain in the chest, back, jaw or upper body that lasts more than a few minutes or keeps coming back; breathlessness; sweating; nausea; dizziness; or a racing heart. A panic attack and a heart attack can feel alike, so let a clinician tell them apart.</p>'
where slug = 'cathinones' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Heart conditions</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>Too much at once</h2><p>Overdose is unlikely from snorting or smoking, and more likely when a large amount is injected or taken rectally. Typical signs are frightening dizziness, a racing heart and a sharp rise in body temperature, often with an urge to cool down. If these do not ease within five to ten minutes, or body temperature stays at 39.4 °C or above, call an ambulance and say that a stimulant was injected and the person is overheating. Sudden unconsciousness with very slow breathing does not fit a stimulant overdose and can mean the drug was contaminated with an opioid such as fentanyl.</p>'
where slug in ('methamphetamine', 'mephedrone') and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Too much at once</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>Helping someone through it</h2><p>Symptoms that often appear after meth or cathinones and little sleep include feeling watched or listened to, believing phones or computers are bugged, hearing voices, seeing figures at the edge of vision, or feeling insects under the skin. What helps most is making the surroundings feel safer: more light, porn turned off, a quieter room, and offering choices rather than instructions, because feeling trapped makes paranoia worse. It becomes an emergency when the person is in great distress or a danger to themselves or others. If they distrust paramedics or the police, you can call emergency services yourself and ask how to proceed.</p>'
where slug = 'drug-induced-psychosis' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Helping someone through it</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>When injecting becomes an emergency</h2><p>Three situations need urgent care. An infection in a vein can lead to sepsis: chills, fever, very fast breathing and a racing heart, later confusion, vomiting, blotchy skin or passing little urine. Call an ambulance. Injecting a larger amount of air can cause an embolism: breathlessness, chest pain, confusion, sudden weakness or bluish skin also need an ambulance. And if a needle may have been used by someone else, ask for HIV post-exposure prophylaxis (PEP) as soon as possible and within 72 hours.</p>'
where slug = 'safer-injecting' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>When injecting becomes an emergency</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>Typical regimen</h2><p>Where it is prescribed, the usual regimen is a single 200 mg dose of doxycycline taken as soon as possible after condomless sex, ideally within 24 hours and no later than 72 hours, and not more than 200 mg in 24 hours. It does not protect against herpes, HPV and genital warts, or mpox.</p>'
where slug = 'doxy-pep' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Typical regimen</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>Daily and on-demand schedules</h2><p>Oral PrEP with tenofovir and emtricitabine is usually taken as one tablet a day. On-demand or event-based PrEP, often called 2-1-1, is an alternative studied in cisgender men who have anal sex: two tablets 2 to 24 hours before sex, then one tablet 24 hours and another 48 hours after the first dose, continuing one a day until two days after the last sex. It is not recommended for vaginal or frontal sex or for people with hepatitis B, and in some countries, including Germany, it is used off-label. Ask the prescriber which schedule fits before switching.</p>'
where slug = 'prep' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Daily and on-demand schedules</h2>%';

-- ---------------------------------------------------------------------------
-- PART D -- fill an empty description. Filling a NULL destroys nothing.
-- ---------------------------------------------------------------------------

update unified_tags set
  description = 'Flushing the rectum with water, either to clean out before anal sex or as a practice in its own right. Body-warm water and modest amounts are gentler; frequent enemas can irritate the lining and disturb the gut flora, and nozzles should not be shared.',
  short_description = coalesce(nullif(btrim(short_description), ''), 'Flushing the rectum with water, before anal sex or as a practice in itself.')
where slug = 'enemas' and status = 'active' and coalesce(btrim(description), '') = '';

-- ---------------------------------------------------------------------------
-- POSTCONDITIONS. Soft on preconditions, hard on postconditions: every write
-- above is guarded, and the checks assert the reached state, so a concurrent
-- session that made the same change first satisfies them too.
-- ---------------------------------------------------------------------------

do $verify$
declare
  v_n int;
  v_bad int;
begin
  -- A: 13 new rows, active, unpublished (utility), reviewed, with prose, and with all
  -- three category representations agreeing.
  select count(*) into v_n
  from _hf_new n
  join unified_tags t on t.slug = n.slug
  join tag_categories c on c.id = t.category_id and c.slug = n.cat
  where t.status = 'active'
    and t.seo_indexable = false
    and t.publication_role = 'utility'
    and t.category = c.name
    and public.tag_has_prose(t.description, t.short_description)
    and coalesce(t.long_description, '') <> ''
    and exists (
      select 1 from tag_category_assignments a
      where a.tag_id = t.id and a.is_primary and a.category_id = t.category_id
    );
  if v_n <> 13 then
    raise exception 'postcondition A: expected 13 fully-wired new rows, found %', v_n;
  end if;

  -- B: every alias exists, approved, on the intended active row.
  select count(*) into v_n
  from _hf_alias a
  join tag_aliases x on x.alias_slug = public.normalize_tag_slug(a.alias_name)
  join unified_tags t on t.id = x.canonical_tag_id
  where t.slug = a.canonical and t.status = 'active' and x.review_status = 'approved';
  if v_n <> 16 then
    raise exception 'postcondition B: expected 16 approved aliases on the intended rows, found %', v_n;
  end if;

  -- B2: no alias shadows a live tag slug.
  select count(*) into v_bad
  from _hf_alias a
  join unified_tags u on u.slug = public.normalize_tag_slug(a.alias_name);
  if v_bad <> 0 then
    raise exception 'postcondition B2: % alias(es) shadow a tag slug', v_bad;
  end if;

  -- B3: the two refused aliases were not created.
  select count(*) into v_bad
  from tag_aliases x
  join unified_tags t on t.id = x.canonical_tag_id
  where (x.alias_slug = 'piles' and t.slug = 'hemorrhoids')
     or (x.alias_slug = 'affenpocken' and t.slug = 'mpox');
  if v_bad <> 0 then
    raise exception 'postcondition B3: % refused alias(es) were created', v_bad;
  end if;

  -- C: each appended section is present exactly once on its row.
  select count(*) into v_n
  from (values
    ('g-hole', 'Helping someone in G-sleep'),
    ('cathinones', '<h2>Heart conditions</h2>'),
    ('methamphetamine', '<h2>Too much at once</h2>'),
    ('mephedrone', '<h2>Too much at once</h2>'),
    ('drug-induced-psychosis', '<h2>Helping someone through it</h2>'),
    ('safer-injecting', '<h2>When injecting becomes an emergency</h2>'),
    ('doxy-pep', '<h2>Typical regimen</h2>'),
    ('prep', '<h2>Daily and on-demand schedules</h2>')
  ) v(slug, marker)
  join unified_tags t on t.slug = v.slug
  where t.status = 'active'
    and (length(t.long_description) - length(replace(t.long_description, v.marker, ''))) = length(v.marker);
  if v_n <> 8 then
    raise exception 'postcondition C: expected 8 rows carrying their appended section exactly once, found %', v_n;
  end if;

  -- D: enemas now has a description.
  select count(*) into v_bad
  from unified_tags
  where slug = 'enemas' and status = 'active' and coalesce(btrim(description), '') = '';
  if v_bad <> 0 then
    raise exception 'postcondition D: enemas still has an empty description';
  end if;
end
$verify$;
