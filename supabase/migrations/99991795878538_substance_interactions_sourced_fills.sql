-- Drug interaction chart: sourced ratings for substances TripSit does not
-- cover (PDE5 inhibitors, methamphetamine, 3-MMC, kratom, ephedrine,
-- synthetic cannabinoids, and three mephedrone gaps).
--
-- Each row carries the source that states it:
--   FDA label         DailyMed prescribing information (quotes checked on the
--                     live label: tadalafil 5.9, avanafil 5.7,
--                     ephedrine OTC "Do not use")
--   PsychonautWiki    the substance's own page (Dangerous/Unsafe/Uncertain
--                     interaction list), mapped Dangerous -> dangerous,
--                     Unsafe -> unsafe, Uncertain -> caution
--   Papaseit 2020     double-blind controlled trial, mephedrone + alcohol
--
-- Deliberately left out:
--   * sildenafil/vardenafil + alcohol: the labels report no effect at one
--     moderate dose (0.5 g/kg) and say nothing about heavy drinking.
--   * PDE5 inhibitors with any other recreational drug: no label statement.
--   * methamphetamine + cocaine, SSRIs, benzodiazepines: sources disagree.
--   * methamphetamine + MDMA, psilocybin: only TripSit's amphetamine row, and
--     TripSit does not class methamphetamine with amphetamine.
--   * 3-MMC + MAOIs/SSRIs/GHB: the EMCDDA risk assessment says no interaction
--     data exists.
--   * kratom + opioids, pregabalin, SSRIs: mechanism only, no rating.
--   * synthetic cannabinoids + psychedelics: PsychonautWiki marks them
--     uncertain with no reason given.
-- Already rated by eve&rave or rave it safe and left as they are:
-- methamphetamine + MAOIs/tramadol/alcohol/opioids/GHB, 3-MMC + tramadol/alcohol,
-- kratom + alcohol/benzodiazepines, ephedrine + caffeine.
-- A pair another source already rates is never overwritten.

with fills(a, b, status, note, source, url) as (values
  -- PDE5 inhibitors (FDA labels)
  ('tadalafil', 'alcohol', 'caution',
   'Heavy drinking (5 or more units) with tadalafil can drop standing blood pressure and cause dizziness or fainting.',
   'FDA label', 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=bcd8f8ab-81a2-4891-83db-24a0b0e25895'),
  ('cialis', 'alcohol', 'caution',
   'Heavy drinking (5 or more units) with Cialis can drop standing blood pressure and cause dizziness or fainting.',
   'FDA label', 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=bcd8f8ab-81a2-4891-83db-24a0b0e25895'),
  ('avanafil', 'alcohol', 'caution',
   'More than 3 units of alcohol with avanafil can drop standing blood pressure and cause dizziness or fainting.',
   'FDA label', 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=fa7d93e3-b69b-4e02-8146-89760cd8e9d6'),

  -- Methamphetamine
  ('methamphetamine', 'ketamine', 'caution',
   'Raises the risk of delusions and psychosis.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Methamphetamine'),
  ('methamphetamine', 'cannabis', 'caution',
   'Can cause anxiety and paranoia.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Methamphetamine'),
  ('methamphetamine', 'caffeine', 'caution',
   'Adds strain on the heart.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Methamphetamine'),
  ('methamphetamine', 'lsd', 'caution',
   'Can cause anxiety and thought loops.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Methamphetamine'),

  -- 3-MMC
  ('3-mmc', 'mdma', 'unsafe',
   'Pushes heart rate and blood pressure up and may add to MDMA''s neurotoxicity.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/3-MMC'),
  ('3-mmc', 'cocaine', 'unsafe',
   'Two stimulants together can push heart rate and blood pressure to dangerous levels.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/3-MMC'),
  ('3-mmc', 'amphetamine', 'unsafe',
   'Two stimulants together can push heart rate and blood pressure to dangerous levels.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/3-MMC'),
  ('3-mmc', 'ketamine', 'caution',
   'Raises the risk of delusions and psychosis.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/3-MMC'),

  -- Kratom (acts on opioid receptors)
  ('kratom', 'ghb', 'dangerous',
   'Strong, unpredictable combination that can cause unconsciousness quickly.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Kratom'),
  ('kratom', 'tramadol', 'dangerous',
   'Seizure risk and added breathing depression.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Kratom'),
  ('kratom', 'maois', 'caution',
   'Rare severe reactions are reported when MAOIs are combined with opioids.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Kratom'),

  -- Ephedrine (OTC label)
  ('ephedrine', 'maois', 'dangerous',
   'Do not use while taking an MAOI or for 2 weeks after stopping one.',
   'FDA label', 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=e338deef-efad-1d82-e053-2995a90a1bf9'),

  -- Synthetic cannabinoids
  ('synthetic-cannabinoids', 'amphetamine', 'caution',
   'Stimulants raise anxiety and the risk of paranoia.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Synthetic_cannabinoid'),
  ('synthetic-cannabinoids', 'cocaine', 'caution',
   'Stimulants raise anxiety and the risk of paranoia.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Synthetic_cannabinoid'),

  -- Mephedrone gaps
  ('mephedrone', 'alcohol', 'caution',
   'In a controlled trial, alcohol increased mephedrone''s effect on heart rate and blood pressure, and mephedrone made people feel less drunk.',
   'Papaseit et al. 2020 (Front Pharmacol)', 'https://doi.org/10.3389/fphar.2019.01588'),
  ('mephedrone', 'ketamine', 'caution',
   'Raises the risk of delusions and psychosis.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Mephedrone'),
  ('mephedrone', 'cocaine', 'caution',
   'Adds strain on the heart.',
   'PsychonautWiki', 'https://psychonautwiki.org/wiki/Mephedrone')
),
resolved as (
  select least(ta.id, tb.id) lo, greatest(ta.id, tb.id) hi, f.status, f.note, f.source, f.url
    from fills f
    join public.unified_tags ta on ta.slug = f.a
    join public.unified_tags tb on tb.slug = f.b
)
insert into public.substance_interactions
  (tag_a_id, tag_b_id, status, note, source, source_url, fetched_at, updated_at)
select r.lo, r.hi, r.status, r.note, r.source, r.url, now(), now()
  from resolved r
 where not exists (select 1 from public.substance_interactions si
                    where si.tag_a_id = r.lo and si.tag_b_id = r.hi);

do $verify$
declare
  v_resolved int;
  v_present  int;
begin
  -- Every slug in the list must exist; a typo would silently drop a rating.
  select count(*) into v_resolved
    from unnest(array['tadalafil','cialis','avanafil','alcohol','methamphetamine','maois','tramadol',
                      'opioids','ghb','ketamine','cannabis','caffeine','lsd','3-mmc','mdma','cocaine',
                      'amphetamine','kratom','benzodiazepines','ephedrine','synthetic-cannabinoids',
                      'mephedrone']) s
    join public.unified_tags t on t.slug = s;
  if v_resolved <> 22 then
    raise exception 'sourced fills: only % of 22 slugs resolve', v_resolved;
  end if;

  -- Each new substance now has at least one rating from a source it names.
  select count(distinct t.slug) into v_present
    from public.substance_interactions si
    join public.unified_tags t on t.id in (si.tag_a_id, si.tag_b_id)
   where si.source in ('FDA label', 'PsychonautWiki', 'Papaseit et al. 2020 (Front Pharmacol)')
     and t.slug in ('tadalafil','cialis','avanafil','methamphetamine','3-mmc','kratom','ephedrine',
                    'synthetic-cannabinoids','mephedrone');
  if v_present <> 9 then
    raise exception 'sourced fills: only % of 9 substances gained a rating', v_present;
  end if;
end
$verify$;
