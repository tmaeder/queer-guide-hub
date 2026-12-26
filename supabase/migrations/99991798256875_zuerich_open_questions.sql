-- Answers for the Zürich venues whose dates, hours or website were still open (2026-12-25).
--
--   Dynasty Club   gave up about ten months after February 2016 (Tages-Anzeiger): 2016.
--   Barometer      one-year party on 18 May 2019 (gay.ch), so opened 2018. Still open on
--                  New Year's Eve 2021, listed as closed by about 2023; no exact date found.
--   Rathaus Café   zuerich.com, local.ch and stellagastro.ch give the same hours, Mondays
--                  included. The printed guide says Wed-Sun only; the café could not be asked.
--   Apollo         daily 12-20 in the guide, search.ch and Cylex; 12-21 was an old import.
--                  The guide and Cylex name sauna-apollo.ch as the website.
--   Reno's Relax   hours from its own site, renos-relax.ch, equal to the guide; the website
--                  we store is already right.
--
-- Each venue is written once. Rows that moved since this was written are skipped.

select set_config('app.actor', 'migration:99991798256875_zuerich_open_questions', true);

update public.venues v
   set opened_on = coalesce(v.opened_on, x.opened_on),
       opened_on_precision = case when v.opened_on is null then x.op else v.opened_on_precision end,
       closed_on = x.closed_on, closed_on_precision = x.cp,
       closure_source = coalesce(x.source, v.closure_source),
       updated_at = now()
  from (values
    ('dynasty-club-zurich', null::uuid, null::date, null::text, date '2016-01-01', 'year',
     'https://www.tagesanzeiger.ch/zuerich/verbrechen-und-unfaelle/stricher-schlagen-barbetreiber-fast-tot/story/28524493'),
    (null, 'c6b54827-fbc1-46ae-8255-28bb890243aa', date '2018-01-01', 'year', date '2020-01-01', 'decade', null)
  ) x(slug, id, opened_on, op, closed_on, cp, source)
 where (v.id = x.id or v.slug = x.slug)
   and v.duplicate_of_id is null and v.closure_status = 'permanently_closed' and v.closed_on is null;

update public.venues v
   set hours = jsonb_build_object('source', x.source, 'observed_at', '2026-12-25T00:00:00Z',
                                  'display', x.display, 'regular', x.regular::jsonb),
       website = case when v.website = 'https://www.apollo-sauna.ch' then 'https://www.sauna-apollo.ch' else v.website end,
       url_status = case when v.website = 'https://www.apollo-sauna.ch' then null else v.url_status end,
       updated_at = now()
  from (values
    ('134d50e0-185d-453e-9761-63c773155315'::uuid, 'zuerich.com', 'Mon-Fri 13:00-22:00, Sat 12:00-23:00, Sun 12:00-20:00',
     '[{"day":1,"open":"1300","close":"2200"},{"day":2,"open":"1300","close":"2200"},{"day":3,"open":"1300","close":"2200"},{"day":4,"open":"1300","close":"2200"},{"day":5,"open":"1300","close":"2200"},{"day":6,"open":"1200","close":"2300"},{"day":7,"open":"1200","close":"2000"}]'),
    ('26a409ae-d1d0-4518-ad5e-813a3a78ba82', 'zuerich-guide-2026', 'Daily 12:00-20:00',
     '[{"day":1,"open":"1200","close":"2000"},{"day":2,"open":"1200","close":"2000"},{"day":3,"open":"1200","close":"2000"},{"day":4,"open":"1200","close":"2000"},{"day":5,"open":"1200","close":"2000"},{"day":6,"open":"1200","close":"2000"},{"day":7,"open":"1200","close":"2000"}]'),
    ('789d95e9-857c-4cb2-8750-8302b3f4f426', 'renos-relax.ch', 'Sun-Wed 12:00-22:00, Thu 12:00-24:00, Fri-Sat 12:00-04:00',
     '[{"day":1,"open":"1200","close":"2200"},{"day":2,"open":"1200","close":"2200"},{"day":3,"open":"1200","close":"2200"},{"day":4,"open":"1200","close":"+0000"},{"day":5,"open":"1200","close":"0400"},{"day":6,"open":"1200","close":"0400"},{"day":7,"open":"1200","close":"2200"}]')
  ) x(id, source, display, regular)
 where v.id = x.id and v.duplicate_of_id is null and v.hours ->> 'source' = 'spartacus';

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.venues
   where duplicate_of_id is null and closure_status = 'permanently_closed' and closed_on is null
     and (id = 'c6b54827-fbc1-46ae-8255-28bb890243aa' or slug = 'dynasty-club-zurich');
  if v_bad <> 0 then
    raise exception 'P1 failed: % closed Zürich venue(s) still without a closing date', v_bad;
  end if;
end
$verify$;
