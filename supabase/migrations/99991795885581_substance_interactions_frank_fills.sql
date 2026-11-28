-- Drug interaction chart: pairs FRANK rates that the chart had no row for.
--
-- Source: FRANK (talktofrank.com, the UK government's drug information
-- service), every page fetched 2026-11-28. Only FRANK's own prose is used —
-- sentences in "The risks" / "Mixing" — not its combination-checker widget,
-- whose records are category templates (e.g. FRANK files poppers as a
-- depressant and 2C as a stimulant) rather than statements about a pair.
--
--   pregabalin: "It is also dangerous to take pregabalin with alcohol ... using
--     any combination of these types of drugs with or without alcohol increases
--     the risk of overdose and death"
--   synthetic-opioids: "There is a greater risk of overdose and death if you mix
--     synthetic opioids with other drugs that suppress breathing such as
--     alcohol, benzodiazepines ... and/or other opiate drugs (like heroin)"
--   opiateopioid-painkillers: "There is a greater risk of overdose and death if
--     you are mixing opioid painkillers with ... other opioid drugs"
--   speed: "There is a risk when using a range of stimulant drugs at the same
--     time" (mephedrone is FRANK's named example of a cathinone stimulant)
--
-- Deliberately NOT done: where FRANK's prose rates a pair more severely than
-- the source already on the chart (cocaine + alcohol, methamphetamine +
-- alcohol, ketamine + benzodiazepines, poppers + alcohol, pregabalin +
-- tramadol), the existing row stays. The chart holds one rating per pair and
-- each is credited to the body that made it; replacing another source's
-- rating would misattribute it. A pair another source already rates is never
-- touched (NOT EXISTS below).

with fills(a, b, status, note, url) as (values
  ('alcohol', 'pregabalin', 'dangerous',
   'Taking pregabalin with alcohol or other depressants raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/pregabalin'),
  ('heroin', 'fentanyl', 'dangerous',
   'Mixing synthetic opioids with other opiates such as heroin raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/synthetic-opioids'),
  ('fentanyl', 'morphine', 'dangerous',
   'Mixing synthetic opioids with other opiates raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/synthetic-opioids'),
  ('fentanyl', 'oxycodone', 'dangerous',
   'Mixing synthetic opioids with other opiates raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/synthetic-opioids'),
  ('heroin', 'morphine', 'dangerous',
   'Mixing opioid painkillers with other opioids raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/opiateopioid-painkillers'),
  ('heroin', 'oxycodone', 'dangerous',
   'Mixing opioid painkillers with other opioids raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/opiateopioid-painkillers'),
  ('morphine', 'oxycodone', 'dangerous',
   'Mixing opioid painkillers with other opioids raises the risk of overdose and death.',
   'https://www.talktofrank.com/drug/opiateopioid-painkillers'),
  ('amphetamine', 'mephedrone', 'caution',
   'Using several stimulants at the same time carries a risk.',
   'https://www.talktofrank.com/drug/speed')
),
resolved as (
  select least(ta.id, tb.id) lo, greatest(ta.id, tb.id) hi, f.status, f.note, f.url
    from fills f
    join public.unified_tags ta on ta.slug = f.a
    join public.unified_tags tb on tb.slug = f.b
)
insert into public.substance_interactions
  (tag_a_id, tag_b_id, status, note, source, source_url, fetched_at, updated_at)
select r.lo, r.hi, r.status, r.note, 'FRANK', r.url, now(), now()
  from resolved r
 where not exists (select 1 from public.substance_interactions si
                    where si.tag_a_id = r.lo and si.tag_b_id = r.hi);

do $verify$
declare
  v_missing int;
begin
  -- End state: every pair is rated by someone. Whoever holds it, none is
  -- left empty — a later source taking a pair first is fine.
  select count(*) into v_missing
    from (values ('alcohol','pregabalin'), ('heroin','fentanyl'), ('fentanyl','morphine'),
                 ('fentanyl','oxycodone'), ('heroin','morphine'), ('heroin','oxycodone'),
                 ('morphine','oxycodone'), ('amphetamine','mephedrone')) v(a, b)
    join public.unified_tags ta on ta.slug = v.a
    join public.unified_tags tb on tb.slug = v.b
    left join public.substance_interactions si
      on si.tag_a_id = least(ta.id, tb.id) and si.tag_b_id = greatest(ta.id, tb.id)
   where si.id is null;
  if v_missing > 0 then
    raise exception 'frank fills: % of 8 pairs still unrated', v_missing;
  end if;
end
$verify$;
