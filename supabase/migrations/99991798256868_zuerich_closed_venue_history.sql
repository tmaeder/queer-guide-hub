-- Zürich: keep closed queer venues as history, remove duplicates, correct hours.
--
-- Source: a hand-made guide ("Queere Locations in Zürich", December 2026) compared
-- with our rows, then checked by web search. Venue websites could not be opened.
--
-- 1. Merged (one place, two live rows; undo with unmerge_venues(audit_id)):
--      Predigerhof      <- Predigerhof Bistro Bar   Mühlegasse 15
--      Apollo           <- Apollo Sauna             Seilergraben 41
--
-- 2. Closed, kept as history:
--      Predigerhof   2002 - July 2026. Reported by Display Magazin; the company
--                    has been in liquidation since 2026-07-16.
--      T&M           1987 - 23 Feb 2013 (gay.ch portrait of Heaven).
--      Barfüsser     Aug 1956 - 2022. NOT merged into kweer: another operator and
--                    a chapter of its own. "renamed" = the record ends where the
--                    successor at the same address begins.
--      Barometer     Farewell announced on its own website, without a date, so
--                    closed_on stays empty.
--
-- 3. Added, already closed: Bistrot Chez Marion (1957 - 2021) and Dynasty Club
--    (closing date not documented, so left empty).
--
-- 4. Hours: kweer from zuerich.com. Männerzone's row carried the shop's daytime
--    hours; the bar's come from the guide and TravelGay.
--
-- 5. nearby_map_points() still returned closed venues as map pins.
--
-- closed_at and seo_indexable follow from closure_status (venues_zz_closure_sync).
-- Rows that moved since this was written are skipped, not overwritten.

select set_config('app.actor', 'migration:99991798256868_zuerich_closed_venue_history', true);

do $zh$
declare
  c_city constant uuid := '35d1d772-8ce7-4c05-92a5-95ea7053b4bf';
  p record;
begin
  for p in
    select * from (values
      ('acd3f038-bd8a-452a-a01a-fb818ceb687b'::uuid, '56d2fae2-3ddd-4044-b09f-76f11f2f0f64'::uuid),
      ('26a409ae-d1d0-4518-ad5e-813a3a78ba82'::uuid, '04e24df4-ff05-49b9-8583-7cd435a65fdf'::uuid)
    ) t(keep_id, drop_id)
  loop
    if exists (select 1 from public.venues k, public.venues d
                where k.id = p.keep_id and d.id = p.drop_id
                  and k.duplicate_of_id is null and d.duplicate_of_id is null
                  and k.city_id = c_city and d.city_id = c_city) then
      perform public._venue_merge_core(p.keep_id, p.drop_id, null);
    else
      raise notice 'skip merge %<-%: a row moved or is already merged', p.keep_id, p.drop_id;
    end if;
  end loop;

  update public.venues v
     set closure_status      = x.status,
         opened_on           = x.opened_on,
         opened_on_precision = x.opened_precision,
         closed_on           = x.closed_on,
         closed_on_precision = x.closed_precision,
         closure_source      = x.source,
         description         = case when v.description is null or v.description = x.old_description
                                    then x.description else v.description end,
         updated_at          = now()
    from (values
      ('acd3f038-bd8a-452a-a01a-fb818ceb687b'::uuid, 'permanently_closed',
       date '2002-01-01', 'year', date '2026-07-01', 'month',
       'https://www.display-magazin.ch/predigerhof-zuerich-schliesst-nach-24-jahren/',
       'Gay bar in the Old Town of Zurich.',
       'Gay bar and bistro in Zurich''s Niederdorf, a regular meeting point for the queer community for 24 years. It closed in July 2026; the operators cited economic difficulties since the pandemic and the sale of the building.'),
      ('c1a86e73-2648-4a90-9661-0a4723c10d93'::uuid, 'permanently_closed',
       date '1987-01-01', 'year', date '2013-02-23', 'day',
       'https://gay.ch/plus/portrait-vor-zehn-jahren-ertoente-der-erste-beat-im-club-heaven-in-zuerich',
       null::text,
       'Gay disco at Marktgasse 14, open from 1987. It closed in February 2013 when the building was converted; Heaven opened nearby the following month.'),
      ('793b2915-0fea-4379-9d50-8c79f4a2a80a'::uuid, 'renamed',
       date '1956-08-01', 'month', date '2022-01-01', 'year',
       'https://gay.ch/plus/history-die-geschichte-einer-der-aeltesten-gay-bars-europas-wird-mit-dem-kweer-weitergefuehrt',
       'Barfüsser is a venue in Zurich, Switzerland.',
       'One of Europe''s oldest gay bars, opened in August 1956. It also became a meeting place for lesbians and, from 1960, for the organisation Der Kreis. It reopened as a sushi bar in 2002. The queer bar kweer has been at this address since October 2022.'),
      ('c6b54827-fbc1-46ae-8255-28bb890243aa'::uuid, 'permanently_closed',
       null, null, null, null,
       'https://www.barometerbar.ch/',
       null,
       'Former gay bar on Brauerstrasse. The operators announced its permanent closure with a farewell party.')
    ) x(id, status, opened_on, opened_precision, closed_on, closed_precision, source, old_description, description)
   where v.id = x.id
     and v.duplicate_of_id is null
     and v.closure_status in ('open', 'unknown', 'presumed_closed');

  insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                             description, tags, data_source, closure_status,
                             opened_on, opened_on_precision, closed_on, closed_on_precision, closure_source)
  select x.name, x.slug, x.category, x.address, '8001', c.name, c.id, 'CH', c.country_id,
         x.description, array['queer-friendly'], 'zuerich-guide-2026', 'permanently_closed',
         x.opened_on, x.opened_precision, x.closed_on, x.closed_precision, x.source
    from (values
      ('Bistrot Chez Marion', 'bistrot-chez-marion-zurich', 'cafe', 'Mühlegasse 22',
       date '1957-01-01', 'year', date '2021-01-01', 'year',
       'https://gay.ch/blog/das-zuercher-chez-marion-schliesst-seine-tueren',
       'Bistro on Zähringerplatz, open from 1957, first as Tea Room Marion. From the 1980s it was a popular meeting place for the LGBTI+ community. It closed in 2021.'),
      ('Dynasty Club', 'dynasty-club-zurich', 'bar', 'Zähringerstrasse 11',
       null, null, null, null,
       'https://zurich.gaycities.com/bars/1438-dynasty-club',
       'Former gay bar in Zurich''s Niederdorf.')
    ) x(name, slug, category, address, opened_on, opened_precision, closed_on, closed_precision, source, description)
    join public.cities c on c.id = c_city
    -- venues.city_id references geo_city_profiles; the CI snapshot can lack the profile.
    join public.geo_city_profiles g on g.place_id = c.id
   where not exists (select 1 from public.venues v
                      where v.slug = x.slug
                         or (v.city_id = c_city and v.duplicate_of_id is null and lower(v.name) = lower(x.name)));

  -- Hours, only while the row still carries the stale imported ones.
  update public.venues
     set hours = jsonb_build_object(
           'source', 'zuerich.com', 'observed_at', '2026-12-25T00:00:00Z',
           'display', 'Mon 08:00-17:00, Tue-Thu 08:00-23:30, Fri 08:00-02:00, Sat 09:00-02:00, Sun 09:00-17:00',
           'regular', '[{"day":1,"open":"0800","close":"1700"},{"day":2,"open":"0800","close":"2330"},
                        {"day":3,"open":"0800","close":"2330"},{"day":4,"open":"0800","close":"2330"},
                        {"day":5,"open":"0800","close":"0200"},{"day":6,"open":"0900","close":"0200"},
                        {"day":7,"open":"0900","close":"1700"}]'::jsonb),
         updated_at = now()
   where id = '8c61eeb2-0dec-40a0-b8df-77e0c63a1ea6' and hours ->> 'source' = 'patroc';

  update public.venues
     set hours = jsonb_build_object(
           'source', 'zuerich-guide-2026', 'observed_at', '2026-12-25T00:00:00Z',
           'display', 'Fri 21:00-03:00, Sat 21:00-02:00',
           'regular', '[{"day":5,"open":"2100","close":"0300"},{"day":6,"open":"2100","close":"0200"}]'::jsonb),
         updated_at = now()
   where id = '123f1a2d-f6ae-479c-a932-063e8bbfd2f6' and hours ->> 'source' = 'spartacus';
end
$zh$;

-- Patched from the live definition: other migrations have changed this function.
do $fn$
declare
  v_def  text := regexp_replace(pg_get_functiondef('public.nearby_map_points(double precision, double precision, double precision, integer)'::regprocedure),
                                '--[^' || chr(10) || ']*', '', 'g');
  v_from constant text := 'and (b.signed_in or v.category is distinct from ''cruising'')';
begin
  if position('v.closed_at is null' in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) <> length(v_from) then
    raise exception 'nearby_map_points: expected the cruising filter exactly once';
  end if;
  execute replace(v_def, v_from, v_from || chr(10) || '       and v.closed_at is null');
end
$fn$;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from (values
      ('acd3f038-bd8a-452a-a01a-fb818ceb687b'::uuid, '56d2fae2-3ddd-4044-b09f-76f11f2f0f64'::uuid),
      ('26a409ae-d1d0-4518-ad5e-813a3a78ba82'::uuid, '04e24df4-ff05-49b9-8583-7cd435a65fdf'::uuid)
    ) t(keep_id, drop_id)
    join public.venues k on k.id = t.keep_id and k.duplicate_of_id is null
    join public.venues d on d.id = t.drop_id and d.duplicate_of_id is null
   where k.city_id = d.city_id;
  if v_bad <> 0 then
    raise exception 'P1 failed: % duplicate pair(s) still live', v_bad;
  end if;

  select count(*) into v_bad
    from public.venues
   where duplicate_of_id is null
     and (id in ('acd3f038-bd8a-452a-a01a-fb818ceb687b', 'c1a86e73-2648-4a90-9661-0a4723c10d93',
                 '793b2915-0fea-4379-9d50-8c79f4a2a80a', 'c6b54827-fbc1-46ae-8255-28bb890243aa')
          or slug in ('bistrot-chez-marion-zurich', 'dynasty-club-zurich'))
     and (closure_status in ('open', 'unknown', 'presumed_closed') or closed_at is null or seo_indexable);
  if v_bad <> 0 then
    raise exception 'P2 failed: % closed venue(s) still read as trading or indexable', v_bad;
  end if;

  if position('v.closed_at is null' in regexp_replace(pg_get_functiondef(
       'public.nearby_map_points(double precision, double precision, double precision, integer)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: nearby_map_points still returns closed venues';
  end if;
end
$verify$;
