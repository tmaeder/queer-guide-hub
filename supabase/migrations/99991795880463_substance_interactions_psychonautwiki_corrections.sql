-- Fact-check of the 15 PsychonautWiki rows added by 99991795878538.
--
-- Each row was re-read against the page's raw wikitext and the shared
-- interaction templates it includes, then cross-checked against TripSit's
-- closest class row. 12 rows match both. Three needed correcting, and the
-- check surfaced one missing pair:
--
--   3-MMC + MDMA          unsafe -> dangerous. The 3-MMC page includes
--                         Template:DangerousInteractions/SerotoninSyndrome,
--                         which rates serotonin releasers (MDMA) Dangerous.
--                         TripSit rates the closest cathinone, mephedrone +
--                         MDMA, Dangerous for the same reason.
--   mephedrone + cocaine  caution -> unsafe. The page's stimulant template
--                         rates other stimulants, cocaine by name, Unsafe.
--   methamphetamine +     note only. PsychonautWiki says psychosis "is
--     ketamine            debatable"; TripSit expects only raised blood
--                         pressure. The old note overstated it.
--   mephedrone + SSRIs    new, dangerous. Same serotonin template, included on
--                         the mephedrone page. No other source rates it.
--
-- Each UPDATE is guarded on the old value and on source = 'PsychonautWiki',
-- so a later correction from any other source is never overwritten.

with pairs as (
  select least(a.id, b.id) lo, greatest(a.id, b.id) hi, v.*
    from (values
      ('3-mmc', 'mdma', 'unsafe', 'dangerous',
       'Both release serotonin: risk of serotonin syndrome. Also strains the heart and may add to MDMA''s neurotoxicity.'),
      ('mephedrone', 'cocaine', 'caution', 'unsafe',
       'Two stimulants together can push heart rate and blood pressure to dangerous levels.'),
      ('methamphetamine', 'ketamine', 'caution', 'caution',
       'Likely to raise blood pressure. Psychosis has been reported, though PsychonautWiki calls the evidence mixed.')
    ) v(sa, sb, old_status, new_status, new_note)
    join public.unified_tags a on a.slug = v.sa
    join public.unified_tags b on b.slug = v.sb
)
update public.substance_interactions si
   set status = p.new_status, note = p.new_note, updated_at = now()
  from pairs p
 where si.tag_a_id = p.lo and si.tag_b_id = p.hi
   and si.source = 'PsychonautWiki' and si.status = p.old_status;

insert into public.substance_interactions
  (tag_a_id, tag_b_id, status, note, source, source_url, fetched_at, updated_at)
select least(a.id, b.id), greatest(a.id, b.id), 'dangerous',
       'Both raise serotonin: risk of serotonin syndrome, which can be fatal.',
       'PsychonautWiki', 'https://psychonautwiki.org/wiki/Mephedrone', now(), now()
  from public.unified_tags a, public.unified_tags b
 where a.slug = 'mephedrone' and b.slug = 'ssris'
   and not exists (select 1 from public.substance_interactions si
                    where si.tag_a_id = least(a.id, b.id) and si.tag_b_id = greatest(a.id, b.id));

do $verify$
declare
  v_bad int;
begin
  -- End state, whichever source now holds each pair: none of the corrected
  -- pairs may still read below the rating PsychonautWiki gives it.
  select count(*) into v_bad
    from (values ('3-mmc','mdma','dangerous'), ('mephedrone','cocaine','unsafe'),
                 ('mephedrone','ssris','dangerous')) v(sa, sb, want)
    join public.unified_tags a on a.slug = v.sa
    join public.unified_tags b on b.slug = v.sb
    left join public.substance_interactions si
      on si.tag_a_id = least(a.id, b.id) and si.tag_b_id = greatest(a.id, b.id)
   where si.id is null
      or public.substance_interaction_rank(si.status) > public.substance_interaction_rank(v.want);
  if v_bad > 0 then
    raise exception 'psychonautwiki corrections: % pairs still under-rated or missing', v_bad;
  end if;

  if exists (select 1 from public.substance_interactions
              where source = 'PsychonautWiki' and note = 'Raises the risk of delusions and psychosis.'
                and tag_a_id in (select id from public.unified_tags where slug in ('methamphetamine','ketamine'))
                and tag_b_id in (select id from public.unified_tags where slug in ('methamphetamine','ketamine'))) then
    raise exception 'psychonautwiki corrections: methamphetamine + ketamine note not corrected';
  end if;
end
$verify$;
