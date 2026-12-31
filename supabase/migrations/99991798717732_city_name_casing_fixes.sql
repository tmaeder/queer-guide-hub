-- Event cards now show the linked cities.name instead of events.city text, so
-- three miscased city names would surface more widely. Slugs are unchanged
-- (auto_slug_from_name only fills empty slugs). Guarded on the bad value.
update public.cities set name = 'Iowa City'
  where id = '85f6cff3-4a57-467a-b9b3-628ef007c3f0' and name = 'Iowa CitY';
update public.cities set name = 'Westerville'
  where id = 'b13e1bde-1b7a-4ced-8420-12e53df11535' and name = 'WESTERVILLE';
update public.cities set name = 'Punta del Este'
  where id = '0ecc8ba0-9042-46c2-bef3-ec9fd259ac43' and name = 'Punta Del Este';
