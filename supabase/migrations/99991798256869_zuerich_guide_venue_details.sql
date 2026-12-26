-- Zürich: the remaining details from the December 2026 guide for open venues.
-- Follows 99991798256868 (closures, duplicates, two sets of hours).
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

select set_config('app.actor', 'migration:99991798256869_zuerich_guide_venue_details', true);

-- One UPDATE for everything, so each venue is written once: a second update of the
-- same row in a transaction makes Postgres re-check its foreign keys.
update public.venues v
   set opened_on = coalesce(v.opened_on, x.opened_on),
       opened_on_precision = case when v.opened_on is null then x.op else v.opened_on_precision end,
       instagram = case when l.fill_instagram then x.instagram else v.instagram end,
       social_links = coalesce(v.social_links, '{}'::jsonb)
         || case when l.fill_instagram then jsonb_build_object('instagram', x.instagram) else '{}'::jsonb end
         || case when x.facebook is not null and v.social_links ->> 'facebook' is null
                 then jsonb_build_object('facebook', x.facebook) else '{}'::jsonb end,
       -- The stored maennerzone.ch times out; the shop's row already uses the .com.
       website = case when v.website = 'https://maennerzone.ch' then 'https://www.maennerzone.com' else v.website end,
       hours = case when x.regular is not null and v.hours ->> 'source' is not distinct from x.old_source
                    then jsonb_build_object('source', 'zuerich-guide-2026', 'observed_at', '2026-12-25T00:00:00Z',
                                            'display', x.display, 'regular', x.regular::jsonb)
                    else v.hours end,
       description = case
         when x.description is not null and (v.description is null or v.description = x.old_description) then x.description
         when x.note is not null and v.description not ilike '%mixed days%' then rtrim(v.description) || E'\n\n' || x.note
         else v.description end,
       category = case when l.to_bar then 'bar' else v.category end,
       -- Stamped as a decision, or guard_venue_category_detail puts the imported category back.
       enrichment_status = case when l.to_bar
         then coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('category_backfill',
                jsonb_build_object('from', v.category, 'applied', 'bar', 'status', 'applied', 'source', 'zuerich-guide-2026',
                                   'decided_at', now(), 'decided_by', 'migration:99991798256869'))
         else v.enrichment_status end,
       address_extra = coalesce(v.address_extra, x.address_extra),
       updated_at = now()
  from (values
    -- kweer
    ('8c61eeb2-0dec-40a0-b8df-77e0c63a1ea6'::uuid, date '2022-10-13', 'day', null::text, null::text,
     null::text, null::text, null::text, null::text, null::text, null::text, null::text),
    -- Cranberry
    ('638527dc-2453-4a71-a625-0fef51dd1eaf', date '1997-01-01', 'year', null, null, null, null, null, null, null, null, null),
    -- Heaven
    ('6bada896-6e57-4ca6-9c5b-5d819c8f540f', date '2013-03-01', 'month', 'https://www.instagram.com/heaven_zurich/', null,
     'spartacus', 'Fri-Sat 22:45-05:00',
     '[{"day":5,"open":"2245","close":"0500"},{"day":6,"open":"2245","close":"0500"}]', null, null, null, null),
    -- Odeon
    ('07ab3490-34af-42aa-9816-a10893059f80', date '1911-07-01', 'day', 'https://www.instagram.com/cafebarodeon/', null,
     null, null, null, null, null, null, null),
    -- Reno's Relax
    ('789d95e9-857c-4cb2-8750-8302b3f4f426', date '1993-01-01', 'year', null, null, null, null, null, null, null,
     'Tuesdays and Fridays are mixed days, open to all genders. Fully renovated in May 2020.', null),
    -- das GLEIS
    ('739d6353-bbaf-41b8-9d5a-c777deb157ce', date '2021-01-01', 'year', null, null, null, null, null, null, null, null, null),
    -- Regenbogenhaus
    ('22b61a52-29a4-4faa-9bcf-da70b3f222c3', date '2021-05-03', 'day', 'https://www.instagram.com/regenbogenhauszh/', null,
     null, 'Wed 15:00-19:00, Fri 15:00-19:00, second Saturday of the month from 11:00',
     '[{"day":3,"open":"1500","close":"1900"},{"day":5,"open":"1500","close":"1900"}]',
     'Regenbogenhaus is a community center in Zürich, CH.',
     'LGBTIQ+ community centre in the Zollhaus and home to more than 35 queer organisations, among them HAZ – Queer Zürich, Milchjugend and Pink Apple. It has a library, advice services and a meeting place where you do not have to buy anything. It also opens on the second Saturday of the month from 11:00.',
     null, null),
    -- Heldenbar
    ('dfb1cd1f-a381-450c-900b-e21a37db3366', date '2000-01-01', 'decade', null, null,
     'patroc', 'Wed 20:00-03:00', '[{"day":3,"open":"2000","close":"0300"}]', null, null, null, null),
    -- Petra's Tip Top Bar
    ('2be20795-2bf8-459e-917c-1138a244e163', null, null, 'https://www.instagram.com/tiptopbar_bypetra/', null,
     'patroc', 'Tue-Thu 18:30-02:00, Fri-Sat 18:30-04:00, Sun 18:30-24:00',
     '[{"day":2,"open":"1830","close":"0200"},{"day":3,"open":"1830","close":"0200"},{"day":4,"open":"1830","close":"0200"},{"day":5,"open":"1830","close":"0400"},{"day":6,"open":"1830","close":"0400"},{"day":7,"open":"1830","close":"+0000"}]',
     null, null, null, null),
    -- Provitreff
    ('78d9bde8-d35e-4061-9f51-2ed7a3e29339', null, null, 'https://www.instagram.com/provitreff/', null,
     null, null, null, null, null, null, null),
    -- Männerzone
    ('123f1a2d-f6ae-479c-a932-063e8bbfd2f6', null, null, null, 'https://www.facebook.com/maennerzone', null, null, null,
     'Männerzone is a bar in Zurich.',
     'Gay cruising, leather and fetish bar near Langstrasse. The fetish shop of the same name is nearby on Hohlstrasse.',
     null, null),
    -- MZ-Shop
    ('6ac52c55-4479-4d98-8a7d-7e4b0529b37f', null, null, null, null, null, null, null, null, null, null, 'Innenhof')
  ) x(id, opened_on, op, instagram, facebook, old_source, display, regular, old_description, description, note, address_extra)
  cross join lateral (
    select x.instagram is not null and w.instagram is null and w.social_links ->> 'instagram' is null as fill_instagram,
           w.id = '739d6353-bbaf-41b8-9d5a-c777deb157ce' and w.category = 'cafe' as to_bar
      from public.venues w where w.id = x.id
  ) l
 where v.id = x.id and v.duplicate_of_id is null;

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
