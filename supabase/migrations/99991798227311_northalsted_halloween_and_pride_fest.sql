-- The other Northalsted Business Alliance festivals (northalsted.com).
--
-- HAUNTED HALSTED HALLOWEEN PARADE had no festival brand: the brand linker
-- only creates brands from editions lasting 20 hours or more, and a one-day
-- parade never does. 13 event rows sat unlinked. Official page
-- (/main-events/haunted-halsted-halloween-parade/): every 31 October on
-- Halsted from Belmont to Addison; 2026 was the 30th parade and added
-- Haunted Halsted Fest (12pm-10pm), parade at 7pm, costume contest at 8pm.
-- One row per year is linked (2010-2014 and 2026, the year numbers in their
-- titles agree with "30th in 2026"); the other 2026 and 2014 rows are
-- duplicates from other sources and are left for the dedup engine.
-- The 2027 row (lavenderatlas) was stored at 00:00 UTC, i.e. 7pm Chicago on
-- 31 October, but the site reads 00:00 UTC as a date-only value and showed it
-- on 1 November. It is set to the 2026 schedule on 31 October 2027
-- (12pm-10pm Chicago); the 2027 programme is not announced yet.
--
-- CHICAGO PRIDE FEST already existed (description, website). Its location was
-- Chicago's downtown centroid; the official page puts the festival on Halsted
-- from Addison to Grace (3600-3760 N), so the brand and its 2027 edition get
-- 3700 N Halsted. The 2026 edition was unlinked.
--
-- CHICAGO PRIDE PARADE is the existing 'chicago-pride' brand, organised by
-- PRIDEChicago, not by the alliance; unchanged.

insert into public.festivals (name, slug, brand_key, description, festival_type, timezone,
                              city, city_id, country, country_id, latitude, longitude,
                              website, is_recurring, recurrence_pattern, start_date, end_date)
select 'Haunted Halsted Halloween Parade', 'haunted-halsted-halloween-parade',
       public.dedup_despace(public.festival_brand_name('Haunted Halsted Halloween Parade')),
       'Halloween parade and costume contest on North Halsted Street from Belmont to Addison in Northalsted '
       || '(Boystown), every 31 October since 1997, organized by the Northalsted Business Alliance. Since 2026 '
       || 'with a daytime street fest before the 7pm parade; the costume contest awards cash prizes.',
       'festival', 'America/Chicago', c.name, c.id, 'US', c.country_id, 41.9437, -87.6494,
       'https://northalsted.com/main-events/haunted-halsted-halloween-parade/', true, 'annual',
       date '2027-10-31', date '2027-10-31'
  from public.cities c
 where c.id = '5a45656d-9963-420a-b199-9184a222d01a'
   and not exists (select 1 from public.festivals f
                    where f.slug = 'haunted-halsted-halloween-parade'
                       or (f.city_id = c.id and f.brand_key = public.dedup_despace(public.festival_brand_name('Haunted Halsted Halloween Parade'))));

update public.events
   set start_date = timestamptz '2027-10-31 12:00 America/Chicago',
       end_date = timestamptz '2027-10-31 22:00 America/Chicago',
       latitude = 41.9437, longitude = -87.6494, updated_at = now()
 where id = 'dcf92427-f079-461b-bc7c-5930945d3a75'
   and start_date = timestamptz '2027-11-01 00:00+00';

update public.events e
   set festival_id = f.id, updated_at = now()
  from public.festivals f
 where f.slug = 'haunted-halsted-halloween-parade' and f.merged_into_id is null
   and e.festival_id is null and e.duplicate_of_id is null
   and e.id in ('dcf92427-f079-461b-bc7c-5930945d3a75',   -- 2027
                '037beac7-6ba3-44ce-81d9-a4f6331b8d3e',   -- 2026, 30th, Parade & Fest (qcal)
                '8cfd9f9d-06a6-45ef-90cc-f83184b3def3',   -- 2014, 18th
                'ec197cce-3d84-4842-9e29-03018d3bfaad',   -- 2013
                '452cd200-d37a-4d1e-adfb-6150434cc71f',   -- 2012
                'b153dc3b-c258-4f5c-a95e-1639cc44d5bc',   -- 2011
                '09694536-dfe9-45a8-9ba7-b144613b1d38');  -- 2010, 14th

update public.festivals
   set latitude = 41.9486, longitude = -87.6497, updated_at = now()
 where id = '53685865-5bb8-479d-b5d8-898acd53a42d'
   and latitude = 41.8781;

update public.events
   set latitude = 41.9486, longitude = -87.6497, updated_at = now()
 where id = 'ffef2c8e-8411-4ac9-890b-effad09e4a85'
   and latitude = 41.8781;

update public.events
   set festival_id = '53685865-5bb8-479d-b5d8-898acd53a42d', updated_at = now()
 where id = '9db17ba3-f33c-41f3-afad-455f74ce0cde'   -- Chicago Pride Fest 2026
   and festival_id is null and duplicate_of_id is null;

do $verify$
declare v_n int; v_expected int;
begin
  -- Counted against the rows that exist, so a database without them (the CI
  -- replay holds only part of production) passes on what it has.
  select count(*) into v_expected
    from public.events
   where duplicate_of_id is null
     and id in ('dcf92427-f079-461b-bc7c-5930945d3a75', '037beac7-6ba3-44ce-81d9-a4f6331b8d3e',
                '8cfd9f9d-06a6-45ef-90cc-f83184b3def3', 'ec197cce-3d84-4842-9e29-03018d3bfaad',
                '452cd200-d37a-4d1e-adfb-6150434cc71f', 'b153dc3b-c258-4f5c-a95e-1639cc44d5bc',
                '09694536-dfe9-45a8-9ba7-b144613b1d38');
  select count(*) into v_n
    from public.festivals f
    join public.events e on e.festival_id = f.id
   where f.slug = 'haunted-halsted-halloween-parade' and f.merged_into_id is null
     and e.id in ('dcf92427-f079-461b-bc7c-5930945d3a75', '037beac7-6ba3-44ce-81d9-a4f6331b8d3e',
                  '8cfd9f9d-06a6-45ef-90cc-f83184b3def3', 'ec197cce-3d84-4842-9e29-03018d3bfaad',
                  '452cd200-d37a-4d1e-adfb-6150434cc71f', 'b153dc3b-c258-4f5c-a95e-1639cc44d5bc',
                  '09694536-dfe9-45a8-9ba7-b144613b1d38');
  if exists (select 1 from public.festivals where slug = 'haunted-halsted-halloween-parade')
     and v_n <> v_expected then
    raise exception 'haunted-halsted-halloween-parade: % of % editions linked', v_n, v_expected;
  end if;

  if exists (select 1 from public.events
              where id = 'dcf92427-f079-461b-bc7c-5930945d3a75'
                and (start_date at time zone 'America/Chicago')::date <> date '2027-10-31') then
    raise exception 'Haunted Halsted 2027 is not on 31 October';
  end if;

  if exists (select 1 from public.festivals
              where id = '53685865-5bb8-479d-b5d8-898acd53a42d' and latitude = 41.8781) then
    raise exception 'chicago-pride-fest still on the downtown centroid';
  end if;
end $verify$;
