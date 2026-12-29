-- Addresses that hold a Spartacus category heading ("Bars", "Cafes").
--
-- The Spartacus import of 2026-04-15 took the first unlabelled p.address line
-- of a listing, which on these pages is the category, not the street. Measured
-- 2026-12-29: 276 venues including merged and closed rows, plus 24
-- organizations and one event that copied the value.
--
-- Only these exact headings are cleared, and on venues only for Spartacus rows.
-- "Various locations" stays: for a travelling party it is a real answer.
-- Postcode, city and coordinates are untouched. The importer now skips these
-- headings (scripts/data-quality/import-spartacus.mjs).

select set_config('app.actor', 'migration:99991798570763_address_is_not_a_category', true);
set local statement_timeout = '10min';

do $addr$
declare
  c_labels constant text[] := array[
    'Bars', 'Danceclubs', 'Restaurants', 'Fashion Shops', 'Leather & Fetish Shops', 'Cafes',
    'Men''s Clubs', 'Sex Shops/Blue Movies', 'Lifestyle Shops', 'Book Shops',
    'Travel And Transport', 'Tattoo/Piercing', 'Massage', 'Escorts & Studios', 'Culture', 'Hotels'];
  v_n int;
begin
  update public.venues set address = null
   where address = any (c_labels) and data_source = 'spartacus';
  get diagnostics v_n = row_count;
  raise notice 'category addresses cleared on % venues', v_n;

  update public.organizations set address = null where address = any (c_labels);
  get diagnostics v_n = row_count;
  raise notice 'category addresses cleared on % organizations', v_n;

  update public.events set address = null where address = any (c_labels);
  get diagnostics v_n = row_count;
  raise notice 'category addresses cleared on % events', v_n;
end
$addr$;
