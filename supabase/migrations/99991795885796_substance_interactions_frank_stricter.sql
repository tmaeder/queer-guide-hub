-- Drug interaction chart: five pairs where FRANK's prose is stricter than the
-- rating the chart showed. The owner decided (2026-11-28) that the stricter,
-- government-published answer wins for these, credited to FRANK.
--
-- Prior ratings, kept here because the row is replaced:
--   cocaine + alcohol           unsafe   (tripsit)
--   methamphetamine + alcohol   unsafe   (eve&rave Substanzhandbuch)
--   ketamine + benzodiazepines  caution  (tripsit)
--   poppers + alcohol           caution  (eve&rave Substanzhandbuch)
--   pregabalin + tramadol       unsafe   (tripsit)
--
-- FRANK (talktofrank.com, fetched 2026-11-28):
--   /cocaine          "The risk of overdose increases if you mix cocaine with
--                      other drugs or alcohol."                     → dangerous
--   /methamphetamine  "Mixing methamphetamine with alcohol ... can increase the
--                      risk of harm or even death."                → dangerous
--   /ketamine         "Mixing with alcohol, benzos, or opiates is dangerous."
--                      No death or overdose claim                  → unsafe
--   /poppers          "Using poppers with alcohol can increase this risk"
--                      (losing consciousness)                      → unsafe
--   /pregabalin       "the risk of overdose and death increases when they are
--                      used together with opioids"                 → dangerous
--
-- Ketamine's benzodiazepine rating also reached Alprazolam, Diazepam,
-- Lorazepam and Midazolam as derived "TripSit (class rating)" rows. Once the
-- class row is FRANK's, refresh_substance_class_interactions() (which derives
-- from TripSit rows only) drops them, so they get FRANK rows of their own:
-- FRANK's /benzodiazepines page names Xanax and Valium and its ketamine
-- sentence covers benzos as a class.
--
-- The TripSit sync only touches rows whose source is 'tripsit', so it will not
-- revert these; it reports them as foreign-source conflicts.

with fixes(a, b, old_source, old_status, status, note, url) as (values
  ('cocaine', 'alcohol', 'tripsit', 'unsafe', 'dangerous',
   'Mixing cocaine with alcohol raises the risk of overdose.',
   'https://www.talktofrank.com/drug/cocaine'),
  ('methamphetamine', 'alcohol', 'eve&rave Substanzhandbuch', 'unsafe', 'dangerous',
   'The stimulant and the depressant interact unpredictably, which can increase the risk of harm or even death.',
   'https://www.talktofrank.com/drug/methamphetamine'),
  ('ketamine', 'benzodiazepines', 'tripsit', 'caution', 'unsafe',
   'Mixing ketamine with benzos is dangerous.',
   'https://www.talktofrank.com/drug/ketamine'),
  ('poppers', 'alcohol', 'eve&rave Substanzhandbuch', 'caution', 'unsafe',
   'Alcohol adds to the risk of passing out on poppers.',
   'https://www.talktofrank.com/drug/poppers'),
  ('pregabalin', 'tramadol', 'tripsit', 'unsafe', 'dangerous',
   'Pregabalin lowers opioid tolerance and can stop breathing together with opioids; the risk of overdose and death increases.',
   'https://www.talktofrank.com/drug/pregabalin')
),
resolved as (
  select least(ta.id, tb.id) lo, greatest(ta.id, tb.id) hi, f.*
    from fixes f
    join public.unified_tags ta on ta.slug = f.a
    join public.unified_tags tb on tb.slug = f.b
)
update public.substance_interactions si
   set status = r.status, note = r.note, source = 'FRANK', source_url = r.url,
       source_pair = null, fetched_at = now(), updated_at = now()
  from resolved r
 where si.tag_a_id = r.lo and si.tag_b_id = r.hi
   and si.source = r.old_source and si.status = r.old_status;

with members(slug) as (values ('alprazolam'), ('diazepam'), ('lorazepam'), ('midazolam')),
resolved as (
  select least(k.id, m.id) lo, greatest(k.id, m.id) hi
    from members x
    join public.unified_tags m on m.slug = x.slug
    join public.unified_tags k on k.slug = 'ketamine'
)
insert into public.substance_interactions
  (tag_a_id, tag_b_id, status, note, source, source_url, fetched_at, updated_at)
select r.lo, r.hi, 'unsafe', 'Mixing ketamine with benzos is dangerous.', 'FRANK',
       'https://www.talktofrank.com/drug/ketamine', now(), now()
  from resolved r
 where not exists (select 1 from public.substance_interactions si
                    where si.tag_a_id = r.lo and si.tag_b_id = r.hi);

do $verify$
declare
  v_bad int;
begin
  -- End state: each pair reads at least as severe as FRANK's rating,
  -- whoever holds it (rank 1 = dangerous, 2 = unsafe).
  select count(*) into v_bad
    from (values ('cocaine','alcohol','dangerous'), ('methamphetamine','alcohol','dangerous'),
                 ('ketamine','benzodiazepines','unsafe'), ('poppers','alcohol','unsafe'),
                 ('pregabalin','tramadol','dangerous'), ('ketamine','alprazolam','unsafe'),
                 ('ketamine','diazepam','unsafe'), ('ketamine','lorazepam','unsafe'),
                 ('ketamine','midazolam','unsafe')) v(a, b, want)
    join public.unified_tags ta on ta.slug = v.a
    join public.unified_tags tb on tb.slug = v.b
    left join public.substance_interactions si
      on si.tag_a_id = least(ta.id, tb.id) and si.tag_b_id = greatest(ta.id, tb.id)
   where si.id is null
      or public.substance_interaction_rank(si.status) > public.substance_interaction_rank(v.want);
  if v_bad > 0 then
    raise exception 'frank stricter: % pairs below FRANK''s rating or missing', v_bad;
  end if;
end
$verify$;
