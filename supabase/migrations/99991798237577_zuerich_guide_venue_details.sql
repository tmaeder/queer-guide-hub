-- Zürich: the remaining details from the December 2026 guide for open venues.
-- Follows 99991798236590 (closures, duplicates, two sets of hours).
--
-- Fields are only filled when empty; hours and stub descriptions are replaced
-- only while the row still carries the imported ones listed here.
--
-- Not taken from the guide:
--   * Rathaus Café hours: the guide says closed on Monday, zuerich.com says open.
--   * Reno's Relax and Apollo hours: the guide matches the weekly hours stored.
--   * Website changes to renosrelax.ch and sauna-apollo.ch: not verifiable, and
--     the stored renos-relax.ch passed our own link check.
--   * Opening years the guide itself calls undocumented.
-- Heldenbar's founding is "2005/2006" in the guide, stored as the 2000s decade.

select set_config('app.actor', 'migration:99991798237577_zuerich_guide_venue_details', true);

update public.venues v
   set opened_on = x.opened_on, opened_on_precision = x.p, updated_at = now()
  from (values
    ('8c61eeb2-0dec-40a0-b8df-77e0c63a1ea6'::uuid, date '2022-10-13', 'day'),  -- kweer
    ('638527dc-2453-4a71-a625-0fef51dd1eaf'::uuid, date '1997-01-01', 'year'), -- Cranberry
    ('6bada896-6e57-4ca6-9c5b-5d819c8f540f'::uuid, date '2013-03-01', 'month'),-- Heaven
    ('07ab3490-34af-42aa-9816-a10893059f80'::uuid, date '1911-07-01', 'day'),  -- Odeon
    ('789d95e9-857c-4cb2-8750-8302b3f4f426'::uuid, date '1993-01-01', 'year'), -- Reno's Relax
    ('739d6353-bbaf-41b8-9d5a-c777deb157ce'::uuid, date '2021-01-01', 'year'), -- das GLEIS
    ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, date '2021-05-03', 'day'),  -- Regenbogenhaus
    ('dfb1cd1f-a381-450c-900b-e21a37db3366'::uuid, date '2000-01-01', 'decade')-- Heldenbar
  ) x(id, opened_on, p)
 where v.id = x.id and v.duplicate_of_id is null and v.opened_on is null;

update public.venues v
   set instagram = x.url,
       social_links = coalesce(v.social_links, '{}'::jsonb) || jsonb_build_object('instagram', x.url),
       updated_at = now()
  from (values
    ('2be20795-2bf8-459e-917c-1138a244e163'::uuid, 'https://www.instagram.com/tiptopbar_bypetra/'),
    ('6bada896-6e57-4ca6-9c5b-5d819c8f540f'::uuid, 'https://www.instagram.com/heaven_zurich/'),
    ('07ab3490-34af-42aa-9816-a10893059f80'::uuid, 'https://www.instagram.com/cafebarodeon/'),
    ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, 'https://www.instagram.com/regenbogenhauszh/'),
    ('78d9bde8-d35e-4061-9f51-2ed7a3e29339'::uuid, 'https://www.instagram.com/provitreff/')
  ) x(id, url)
 where v.id = x.id and v.duplicate_of_id is null and v.instagram is null
   and v.social_links ->> 'instagram' is null;

update public.venues
   set social_links = coalesce(social_links, '{}'::jsonb)
                      || '{"facebook":"https://www.facebook.com/maennerzone"}'::jsonb,
       updated_at = now()
 where id = '123f1a2d-f6ae-479c-a932-063e8bbfd2f6' and social_links ->> 'facebook' is null;

-- The stored maennerzone.ch times out; the shop's row already uses the .com.
update public.venues set website = 'https://www.maennerzone.com', updated_at = now()
 where id = '123f1a2d-f6ae-479c-a932-063e8bbfd2f6' and website = 'https://maennerzone.ch';

update public.venues v
   set hours = jsonb_build_object('source', 'zuerich-guide-2026', 'observed_at', '2026-12-25T00:00:00Z',
                                  'display', x.display, 'regular', x.regular::jsonb),
       updated_at = now()
  from (values
    ('6bada896-6e57-4ca6-9c5b-5d819c8f540f'::uuid, 'spartacus', 'Fri-Sat 22:45-05:00',
     '[{"day":5,"open":"2245","close":"0500"},{"day":6,"open":"2245","close":"0500"}]'),
    ('2be20795-2bf8-459e-917c-1138a244e163'::uuid, 'patroc', 'Tue-Thu 18:30-02:00, Fri-Sat 18:30-04:00, Sun 18:30-24:00',
     '[{"day":2,"open":"1830","close":"0200"},{"day":3,"open":"1830","close":"0200"},{"day":4,"open":"1830","close":"0200"},{"day":5,"open":"1830","close":"0400"},{"day":6,"open":"1830","close":"0400"},{"day":7,"open":"1830","close":"+0000"}]'),
    ('dfb1cd1f-a381-450c-900b-e21a37db3366'::uuid, 'patroc', 'Wed 20:00-03:00',
     '[{"day":3,"open":"2000","close":"0300"}]'),
    ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, null, 'Wed 15:00-19:00, Fri 15:00-19:00, second Saturday of the month from 11:00',
     '[{"day":3,"open":"1500","close":"1900"},{"day":5,"open":"1500","close":"1900"}]')
  ) x(id, old_source, display, regular)
 where v.id = x.id and v.duplicate_of_id is null
   and v.hours ->> 'source' is not distinct from x.old_source;

update public.venues v
   set description = x.description, updated_at = now()
  from (values
    ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, 'Regenbogenhaus is a community center in Zürich, CH.',
     'LGBTIQ+ community centre in the Zollhaus and home to more than 35 queer organisations, among them HAZ – Queer Zürich, Milchjugend and Pink Apple. It has a library, advice services and a meeting place where you do not have to buy anything. It also opens on the second Saturday of the month from 11:00.'),
    ('123f1a2d-f6ae-479c-a932-063e8bbfd2f6'::uuid, 'Männerzone is a bar in Zurich.',
     'Gay cruising, leather and fetish bar near Langstrasse. The fetish shop of the same name is nearby on Hohlstrasse.')
  ) x(id, old_description, description)
 where v.id = x.id and v.duplicate_of_id is null
   and (v.description is null or v.description = x.old_description);

-- Stamped as a decision, or guard_venue_category_detail puts the imported category back.
update public.venues
   set category = 'bar',
       enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
         jsonb_build_object('from', category, 'applied', 'bar', 'status', 'applied', 'source', 'zuerich-guide-2026',
                            'decided_at', now(), 'decided_by', 'migration:99991798237577')),
       updated_at = now()
 where id = '739d6353-bbaf-41b8-9d5a-c777deb157ce' and duplicate_of_id is null and category = 'cafe';

update public.venues set address_extra = 'Innenhof', updated_at = now()
 where id = '6ac52c55-4479-4d98-8a7d-7e4b0529b37f' and duplicate_of_id is null and address_extra is null;

update public.venues
   set description = rtrim(description) || E'\n\nTuesdays and Fridays are mixed days, open to all genders. Fully renovated in May 2020.',
       updated_at = now()
 where id = '789d95e9-857c-4cb2-8750-8302b3f4f426' and duplicate_of_id is null
   and description is not null and description not ilike '%mixed days%';

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad from public.venues
   where duplicate_of_id is null
     and ((id = '6bada896-6e57-4ca6-9c5b-5d819c8f540f' and hours ->> 'source' = 'spartacus')
       or (id in ('2be20795-2bf8-459e-917c-1138a244e163', 'dfb1cd1f-a381-450c-900b-e21a37db3366')
           and hours ->> 'source' = 'patroc')
       or (id in ('8c61eeb2-0dec-40a0-b8df-77e0c63a1ea6', '638527dc-2453-4a71-a625-0fef51dd1eaf',
                  '6bada896-6e57-4ca6-9c5b-5d819c8f540f', '07ab3490-34af-42aa-9816-a10893059f80',
                  '789d95e9-857c-4cb2-8750-8302b3f4f426', '739d6353-bbaf-41b8-9d5a-c777deb157ce',
                  '22b61a52-29a4-4faa-9bcf-da70b3f222c3', 'dfb1cd1f-a381-450c-900b-e21a37db3366')
           and opened_on is null));
  if v_bad <> 0 then
    raise exception 'zuerich guide details: % venue(s) still miss the new hours or opening date', v_bad;
  end if;
end
$verify$;
