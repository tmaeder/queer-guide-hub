-- Ulrichs, the café of Berliner Aids-Hilfe: general contact instead of a
-- person's, and current details. Reported by Ralf on 2026-12-29.
--
--   email    the row published a named person's address; the general one is on
--            berlin-aidshilfe.de/impressum
--   address  held the word "Cafes"
--   phone, hours, website   from berlin-aidshilfe.de/angebote/ulrichs/ (Tue-Thu
--            14-18, kitchen until 17:30); Spartacus had Tue-Thu 11-18 and Friday
--
-- Read as search excerpts on 2026-12-29. Each field changes only while it still
-- holds the value that was read, so a later correction is kept.

select set_config('app.actor', 'migration:99991798565017_ulrichs_berlin_contact', true);

update public.venues
   set email   = case when email like '%@berlin-aidshilfe.de' then 'email@berlin-aidshilfe.de' else email end,
       address = case when address = 'Cafes' then 'Karl-Heinrich-Ulrichs-Straße 11' else address end,
       phone   = case when phone = '+493088564088' then '+493088564080' else phone end,
       website = case when website = 'http://www.berlin-aidshilfe.de' then 'https://www.berlin-aidshilfe.de/angebote/ulrichs/' else website end,
       hours   = case when hours->>'source' = 'spartacus' then jsonb_build_object(
                   'source', 'website',
                   'display', 'Tue-Thu 14:00-18:00',
                   'regular', jsonb_build_array(
                     jsonb_build_object('day', 2, 'open', '1400', 'close', '1800'),
                     jsonb_build_object('day', 3, 'open', '1400', 'close', '1800'),
                     jsonb_build_object('day', 4, 'open', '1400', 'close', '1800')),
                   'observed_at', '2026-12-29T17:30:00Z') else hours end,
       updated_at = now()
 where id = '2cd4295d-108a-478c-8a30-494c52d09a97' and duplicate_of_id is null;
