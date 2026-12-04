-- Serve the global New Arrivals rail directly in date order.
set lock_timeout = '1s';
set statement_timeout = '15s';

create index if not exists marketplace_listings_public_new_arrivals_idx
  on public.marketplace_listings (created_at desc)
  where status = 'active' and overview_eligible and content_rating in ('sfw', 'suggestive');

reset statement_timeout;
reset lock_timeout;
