-- SaferMix + SONAR Berlin + rave it safe comparison pass (2026-12-09).
--
-- Sources compared against the knowledge base:
--   * https://safermix.info/en/  -- SONAR Berlin's drug-combination checker.
--     Its risk data is TripSit's combos.json (it says so in its own footer and
--     ships the file at /config/tripsit/combos.json); SONAR's own layer
--     (/config/safermix_combos.json) adds only an interaction TYPE
--     (synergistic / counteracting / neutral / complex), no risk rating.
--   * https://safer-nightlife.berlin/en/substanzen_/  (16 substance pages)
--   * https://safer-nightlife.berlin/en/themen/       (10 topic pages)
--   * https://safer-nightlife.berlin/en/safer-use/
--   * https://www.raveitsafe.ch/angebotsdetails/substanzen-a-z/ (33 pages),
--     .../mischkonsum/ and .../safe-use/ (CONTACT Nightlife, Bern). A first
--     raveitsafe pass ran on 2026-09-08 (20360101101300-101500); this one
--     re-reads the 33 detail pages for facts rather than headwords.
--
-- VALIDATION, no write needed:
--   * substance_interactions: all 421 SaferMix/TripSit pairs measured against
--     our rows. 418 match our `tripsit` rows exactly, 0 status differences, 0
--     extra rows. The other 3 (alcohol+cocaine, benzodiazepines+ketamine,
--     pregabalin+tramadol) are held by FRANK at a HIGHER risk grade, and the
--     unique pair index lets one source hold a pair -- so there is no gap.
--     SONAR's interaction-type layer has no column to land in and is not imported.
--   * All 16 SONAR substances and all 33 raveitsafe A-Z entries resolve to an
--     active glossary row or an approved alias (mda/mdea -> mda-mdea-mbdb,
--     nachtschattendrogen -> deliriants). No body contradicts either source.
--
-- BOTH SOURCES CONTAIN ERRORS, which is why every timing below is taken only
-- where the two agree, and widened to cover both where they differ:
--   * SONAR's ketamine page opens with a sentence from the speed page, and its
--     amphetamine page carries ketamine's German detection and risk text.
--   * raveitsafe says PEP must start within 48 hours and has "considerable side
--     effects". Current guidance is 72 hours (our `pep` row says so) and modern
--     regimens are generally well tolerated. Not imported.
--   * Where the two disagree, the wider range is used: MDMA onset can take up to
--     90 minutes (raveitsafe) rather than 45 (SONAR); amphetamine lasts 4-12
--     hours, not 4-6; 2C-B 4-8 hours, not 4-6.
-- Mg doses and fixed water rules (SONAR 0.5 l/h, raveitsafe 3 dl/h) are
-- deliberately NOT added: the mdma body already says hydration has no universal
-- formula, and street purity makes a mg figure misleading.
--
-- Refused aliases (ordinary words or names; an approved alias is an
-- auto-tagging rule): snappers, mandy, charlie/charly, snow, nexus, venus, bees,
-- and tusi (the 2c-b body says tusi is a separate market label).

begin;

select set_config('app.actor', 'migration:99991796801876_safermix_sonar_glossary_pass', true);

-- ---------------------------------------------------------------------------
-- PART A -- two duplicate pairs, merged. Both losers have 0 assignments, 0
-- relations, 0 aliases and the same category as the winner.
--   the-come-down     -> comedown       (two rows for one word)
--   mixing-substances -> polydrug-use   (one concept; polydrug-use is the article)
-- The loser's useful content is carried onto the winner first, so the merge
-- loses nothing a reader could see. The polydrug-use section also takes the two
-- raveitsafe Mischkonsum rules that are about timing.
-- ---------------------------------------------------------------------------

update unified_tags
set long_description = long_description
  || ' Comedowns are most associated with MDMA, cocaine, amphetamines and cathinones and can last from hours to several days. Lost sleep and not eating make them worse, and taking more to escape a comedown is a common way a night turns into a multi-day session.'
where slug = 'comedown' and status = 'active'
  and long_description is not null
  and long_description not ilike '%multi-day session%';

update unified_tags
set long_description = long_description
  || '<h2>Combinations with known serious risk</h2><p>Depressants such as GHB/GBL, alcohol, benzodiazepines and opioids together suppress breathing far more than any one alone. MDMA combined with MAO inhibitors or some antidepressants can cause serotonin syndrome. Poppers with erection medicines such as sildenafil or tadalafil can cause a dangerous drop in blood pressure. A stimulant masks how drunk or sedated someone is, which makes it easy to take more of the depressant.</p><p>If substances are combined anyway, wait until the first has reached its full effect before adding another; drugs take very different times to peak. Using a stimulant to put off a comedown, or a sedative to get through one, usually prolongs it and adds its own risks.</p>'
where slug = 'polydrug-use' and status = 'active'
  and long_description is not null
  and long_description not ilike '%Combinations with known serious risk%';

-- The merge trigger inserts into tag_slug_redirects, whose id comes from a
-- sequence. In a database rebuilt from migrations (CI's "Critical paths") that
-- sequence lags behind rows inserted with explicit ids, and the first insert
-- fails on tag_slug_redirects_pkey. Realign it first, exactly as
-- 99991792821318 does. On prod this is a no-op.
select setval('public.tag_slug_redirects_id_seq',
              greatest((select coalesce(max(id), 1) from public.tag_slug_redirects),
                       (select last_value from public.tag_slug_redirects_id_seq)));

do $merge$
declare
  r record;
  v_src uuid; v_tgt uuid;
begin
  for r in select * from (values ('the-come-down','comedown'), ('mixing-substances','polydrug-use')) v(src, tgt) loop
    select id into v_src from unified_tags where slug = r.src and status = 'active';
    select id into v_tgt from unified_tags where slug = r.tgt and status = 'active';
    if v_src is null or v_tgt is null then
      raise notice 'skip merge % -> % (already done or missing)', r.src, r.tgt;
      continue;
    end if;
    update tag_category_assignments set is_primary = false where tag_id = v_src and is_primary;
    perform public.merge_tag_concept(v_tgt, v_src, 'migration:99991796801876', 'safermix-sonar-pass-2026-12-09');
  end loop;
end
$merge$;

-- ---------------------------------------------------------------------------
-- PART B -- timing sections on fourteen substance bodies. Onset, duration and
-- the redosing wait are what both sources lead with and what our bodies left
-- out. Each is APPENDED, never rewritten, and guarded so a re-run or a
-- concurrent edit is a no-op rather than a second copy.
-- ---------------------------------------------------------------------------

create temporary table _timing (slug text primary key, body text not null) on commit drop;

insert into _timing (slug, body) values
('ghb', '<h2>Timing</h2><p>GHB usually takes effect after 10–20 minutes and lasts roughly 1.5–3 hours, sometimes longer. GBL acts faster, often within 5–10 minutes, and is considerably stronger, so an amount of GBL cannot be treated like the same amount of GHB. G is corrosive and is always taken well diluted. Redosing is the usual route to a G overdose: wait at least two hours, ideally longer, before taking more, and note down times and amounts.</p>'),
('mdma', '<h2>Timing</h2><p>Swallowed MDMA usually takes effect after 30–45 minutes, but in some people only after up to 90 minutes. Snorted, it acts within minutes and more intensely, and it irritates the nose. Taking more because nothing seems to be happening yet is a common cause of overdose: wait at least two hours before any top-up. Harm-reduction services recommend leaving several weeks between occasions.</p>'),
('ketamine', '<h2>Timing</h2><p>Snorted, ketamine takes effect after about 5–15 minutes; swallowed, after 15–20 minutes or more. Effects last from about 30 minutes to a few hours, depending on the amount and route. S-ketamine (esketamine) is roughly twice as potent as the usual form. White powders look alike, so label them: mistaking ketamine for a stimulant, or the reverse, means taking an unintended dose of a very different drug.</p>'),
('cocaine', '<h2>Timing</h2><p>Snorted cocaine acts within a few minutes and its effects usually fade within 30–90 minutes; smoked or injected, it acts within seconds and fades within about 20 minutes. The short duration encourages repeated doses, which adds up the strain on the heart. Street cocaine is often cut with other substances, including levamisole, a veterinary medicine that can damage white blood cells; a numbing feeling does not show purity. Shared straws or banknotes can transmit hepatitis C.</p>'),
('amphetamine', '<h2>Timing</h2><p>Snorted amphetamine takes effect within about 2–10 minutes; swallowed, it takes 30–60 minutes. Effects usually last around 4–12 hours depending on the amount, so a late dose delays sleep well into the next day. When swallowing, wait at least 90 minutes before deciding whether to take more.</p>'),
('mephedrone', '<h2>Timing</h2><p>Swallowed, mephedrone usually acts after 10–30 minutes and lasts around 3–5 hours; snorted, it acts within minutes and wears off sooner, typically within 1–4 hours. The short duration drives a strong urge to redose. Waiting at least two hours between doses, and setting a limit beforehand, reduces the risk of a long binge.</p>'),
('2c-b', '<h2>Timing</h2><p>Swallowed 2C-B usually takes effect after 20–60 minutes, peaks after about 1–1.5 hours and lasts around 4–8 hours. Snorting needs a far smaller amount for the same effect, acts within minutes and is often painful. Because the onset is slow, taking more before the first amount has fully taken effect is a common cause of overwhelming experiences.</p>'),
('lsd', '<h2>Timing</h2><p>LSD usually takes effect after 30–60 minutes and lasts around 8–12 hours, so a trip started at night runs well into the next day. Taking more because the first amount seems weak is a common cause of difficult experiences; plan for the whole duration, including getting home.</p>'),
('psilocybin', '<h2>Timing</h2><p>Mushrooms usually take effect after about 30 minutes, sometimes up to an hour, and effects last around 3–6 hours depending on the species and preparation. Wait for the full effect before deciding to take more.</p>'),
('cannabis', '<h2>Timing</h2><p>Smoked or vaped, cannabis acts within minutes and the main effects last 1–2 hours. Eaten, it takes 30 minutes to 2 hours to start and can last 6 hours or much longer. Taking a second edible because the first has not worked yet is the classic cause of an overwhelming experience.</p>'),
('methamphetamine', '<h2>Timing</h2><p>Smoked, methamphetamine acts within seconds; snorted after about 10–20 minutes; swallowed after 30–45 minutes. Effects are long, often 8–24 hours and sometimes longer, because the body breaks it down slowly. A dose late in a session means a very long time without sleep, which adds to the risk of psychosis and overheating.</p>'),
('dmt', '<h2>Timing</h2><p>Smoked or vaporised, DMT acts within seconds and the main experience lasts about 10–20 minutes. Taken orally as ayahuasca, it starts after roughly an hour and lasts several hours. Sit or lie down before smoking it: the onset is too fast to get to safety afterwards.</p>'),
('poppers', '<h2>Timing</h2><p>Poppers act within seconds of inhaling and the effect lasts only one to a few minutes. That short window tempts repeated sniffing in quick succession, which adds up the drop in blood pressure and the lack of oxygen.</p>'),
('nitrous-oxide', '<h2>Timing</h2><p>Nitrous oxide acts within seconds and the effect fades within about 30 seconds to a few minutes. Inhale sitting down, never from a mask or bag over the head, and take breaks to breathe normal air between balloons; repeated use in quick succession is what deprives the body of oxygen.</p>');

update unified_tags u
set long_description = u.long_description || t.body
from _timing t
where u.slug = t.slug
  and u.status = 'active'
  and u.long_description is not null
  and u.long_description not ilike '%<h2>Timing</h2>%';

-- ---------------------------------------------------------------------------
-- PART C -- HIV medicines and party drugs. raveitsafe's GHB page warns that
-- HIV protease inhibitors can strengthen GHB to life-threatening levels; SONAR
-- lists "boosted HIV therapy" as a special risk for MDMA and mephedrone. Our
-- corpus said nothing about it -- not on `chemsex`, not on `antiretroviral`,
-- and no substance_interactions row involves an HIV medicine. On a queer
-- platform this is the single most relevant interaction in the whole source
-- set. The mechanism is the pharmacokinetic boosters ritonavir and cobicistat,
-- which slow the breakdown of many drugs; PrEP (tenofovir/emtricitabine) is not
-- a booster and is not affected.
-- ---------------------------------------------------------------------------

update unified_tags
set long_description = long_description
  || '<h2>HIV medicines and party drugs</h2><p>Some HIV treatments contain a booster, ritonavir or cobicistat, which slows the breakdown of many other drugs. With a booster, MDMA, methamphetamine, mephedrone, ketamine, GHB/GBL and erection medicines such as sildenafil can reach much higher levels than expected, and deaths have been reported. Anyone on boosted HIV treatment should start with a much smaller amount and check combinations with an HIV clinic or an interaction checker such as hiv-druginteractions.org. PrEP made of tenofovir and emtricitabine does not contain a booster and has no relevant interactions with these drugs.</p>'
where slug = 'chemsex' and status = 'active'
  and long_description is not null
  and long_description not ilike '%HIV medicines and party drugs%';

update unified_tags
set long_description = long_description
  || ' Some regimens include a booster, ritonavir or cobicistat, that raises the level of other drugs in the body, including MDMA, methamphetamine, ketamine, GHB/GBL and erection medicines; check combinations with the HIV clinic.'
where slug = 'antiretroviral' and status = 'active'
  and long_description is not null
  and long_description not ilike '%ritonavir or cobicistat%';

-- ---------------------------------------------------------------------------
-- PART D -- one missing concept. SONAR's "Safer Hearing" topic: the glossary
-- had no row for hearing protection, tinnitus or earplugs under any spelling.
-- Created unpublished (utility, seo_indexable=false), like every creation in
-- this series. All three category representations are set by hand, because
-- neither category trigger fires on INSERT. publication_role is explicit
-- because it has no default (see 99991791039872).
-- ---------------------------------------------------------------------------

insert into unified_tags (
  name, slug, description, short_description, category_id, category,
  status, seo_indexable, human_reviewed, is_adult, is_sensitive, usage_count,
  publication_role
)
select 'Hearing Protection', 'hearing-protection',
  'Protecting your hearing from loud music in clubs, at concerts and at festivals. Ringing or muffled hearing after a night out is a sign of strain, and repeated exposure causes permanent hearing loss and tinnitus. Filtered music earplugs lower the volume while keeping the sound balanced; distance from the speakers and quiet breaks reduce the dose further. Alcohol, sedatives and dissociatives make loud music feel less unpleasant, so people underestimate the exposure. Ringing that lasts more than a day, or hearing loss with dizziness or a feeling of pressure, needs prompt medical assessment.',
  'Protecting your hearing from loud music in clubs and at festivals.',
  c.id, c.name, 'active', false, true, false, false, 0, 'utility'
from tag_categories c
where c.slug = 'health'
  and not exists (select 1 from unified_tags t where t.slug = 'hearing-protection')
  and not exists (select 1 from tag_aliases a where a.alias_slug = 'hearing-protection');

insert into tag_category_assignments (tag_id, category_id, is_primary)
select t.id, c.id, true
from unified_tags t join tag_categories c on c.slug = 'health'
where t.slug = 'hearing-protection'
  and not exists (select 1 from tag_category_assignments x where x.tag_id = t.id and x.is_primary);

-- ---------------------------------------------------------------------------
-- PART E -- aliases. Approved, because display, auto-tagging and the search
-- bridge are all approved-only. Two existing `auto` rows are promoted: Lachgas
-- (German for nitrous oxide) and XTC (retyped as the abbreviation it is).
-- ---------------------------------------------------------------------------

create temporary table _new_aliases (
  alias_slug text primary key, alias_name text not null,
  canonical text not null, atype text not null
) on commit drop;

insert into _new_aliases (alias_slug, alias_name, canonical, atype) values
  ('safer-hearing', 'Safer Hearing', 'hearing-protection', 'synonym'),
  ('earplugs', 'Earplugs', 'hearing-protection', 'covers'),
  ('come-down', 'Come-down', 'comedown', 'spelling_variant'),
  ('keta', 'Keta', 'ketamine', 'synonym'),
  ('esketamine', 'Esketamine', 'ketamine', 'covers'),
  ('s-ketamine', 'S-Ketamine', 'ketamine', 'covers'),
  ('shrooms', 'Shrooms', 'psilocybin', 'synonym'),
  ('psilocybe', 'Psilocybe', 'psilocybin', 'covers'),
  ('protease-inhibitors', 'Protease Inhibitors', 'antiretroviral', 'covers'),
  ('ritonavir', 'Ritonavir', 'antiretroviral', 'covers'),
  ('cobicistat', 'Cobicistat', 'antiretroviral', 'covers');

insert into tag_aliases (canonical_tag_id, alias_name, alias_slug, alias_type, review_status)
select t.id, a.alias_name, a.alias_slug, a.atype, 'approved'
from _new_aliases a
join unified_tags t on t.slug = a.canonical and t.status = 'active'
where not exists (select 1 from tag_aliases x where x.alias_slug = a.alias_slug)
  and not exists (select 1 from unified_tags u where u.slug = a.alias_slug);

update tag_aliases set review_status = 'approved'
where alias_slug = 'lachgas' and review_status = 'auto'
  and canonical_tag_id = (select id from unified_tags where slug = 'nitrous-oxide' and status = 'active');

update tag_aliases set review_status = 'approved', alias_type = 'abbreviation'
where alias_slug = 'xtc' and review_status = 'auto'
  and canonical_tag_id = (select id from unified_tags where slug = 'mdma' and status = 'active');

-- ---------------------------------------------------------------------------
-- Postconditions. Soft on preconditions, hard on the end state.
-- ---------------------------------------------------------------------------
do $verify$
declare v int;
begin
  select count(*) into v from unified_tags
   where slug in ('ghb','mdma','ketamine','cocaine','amphetamine','mephedrone','2c-b',
                  'lsd','psilocybin','cannabis','methamphetamine','dmt','poppers','nitrous-oxide')
     and status = 'active'
     and (select count(*) from regexp_matches(long_description, '<h2>Timing</h2>', 'g')) = 1;
  if v <> 14 then raise exception 'P1 failed: % of 14 bodies carry exactly one Timing section', v; end if;

  -- the appended section must not have replaced the existing body
  select count(*) into v from unified_tags
   where slug in ('ghb','mdma','ketamine','cocaine','amphetamine','mephedrone','2c-b',
                  'lsd','psilocybin','cannabis','methamphetamine','dmt','poppers','nitrous-oxide')
     and position('<h2>Timing</h2>' in long_description) > 400;
  if v <> 14 then raise exception 'P2 failed: % of 14 bodies kept their original text before Timing', v; end if;

  select count(*) into v from unified_tags
   where (slug, status) in (('the-come-down','merged'), ('mixing-substances','merged'))
     and merged_into_id in (select id from unified_tags where slug in ('comedown','polydrug-use') and status = 'active');
  if v <> 2 then raise exception 'P3 failed: % of 2 duplicates merged into an active winner', v; end if;

  select count(*) into v from unified_tags t
   join tag_categories c on c.id = t.category_id and c.slug = 'health'
   join tag_category_assignments a on a.tag_id = t.id and a.is_primary and a.category_id = c.id
   where t.slug = 'hearing-protection' and t.status = 'active' and t.category = c.name
     and not t.seo_indexable and t.publication_role = 'utility';
  if v <> 1 then raise exception 'P4 failed: hearing-protection missing or not filed on all three category representations'; end if;

  -- Counted against what this file COULD write, not a fixed 13: CI rebuilds
  -- from a snapshot where some canonicals or the auto rows for lachgas/xtc do
  -- not exist, and an exact count there aborted `Critical paths`. What must
  -- never happen is an alias this file was able to add that is missing, or one
  -- of the listed aliases left un-approved on its intended canonical.
  select count(*) into v
    from (values ('safer-hearing','hearing-protection'),('earplugs','hearing-protection'),('come-down','comedown'),
                 ('keta','ketamine'),('esketamine','ketamine'),('s-ketamine','ketamine'),('shrooms','psilocybin'),
                 ('psilocybe','psilocybin'),('protease-inhibitors','antiretroviral'),('ritonavir','antiretroviral'),
                 ('cobicistat','antiretroviral')) n(alias_slug, canonical)
    join unified_tags c on c.slug = n.canonical and c.status = 'active'
   where not exists (select 1 from unified_tags u where u.slug = n.alias_slug)
     and not exists (select 1 from tag_aliases a
                      where a.alias_slug = n.alias_slug and a.review_status = 'approved');
  if v <> 0 then raise exception 'P5 failed: % addable aliases missing or not approved', v; end if;
  select count(*) into v from tag_aliases a
    join unified_tags t on t.id = a.canonical_tag_id
   where (a.alias_slug = 'lachgas' and t.slug = 'nitrous-oxide' or a.alias_slug = 'xtc' and t.slug = 'mdma')
     and t.status = 'active' and a.review_status <> 'approved';
  if v <> 0 then raise exception 'P5b failed: lachgas or xtc still not approved'; end if;

  select count(*) into v from tag_aliases
   where alias_slug in ('snappers','mandy','charlie','charly','snow','nexus','venus','bees','tusi')
     and review_status = 'approved';
  if v <> 0 then raise exception 'P6 failed: a refused ordinary-word alias is approved'; end if;

  -- Every active row with a body that this file appends to must carry the text.
  select count(*) into v from unified_tags
   where status = 'active' and long_description is not null
     and ((slug = 'chemsex' and long_description not ilike '%<h2>HIV medicines and party drugs</h2>%')
       or (slug = 'antiretroviral' and long_description not ilike '%ritonavir or cobicistat%'));
  if v <> 0 then raise exception 'P7 failed: % rows lack the HIV booster warning', v; end if;
end
$verify$;

commit;
