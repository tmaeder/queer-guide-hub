-- Category cards and facets currently read thousands of heap pages before
-- their photos can load. Keep the ordered LIMIT and facet counts in indexes.
set local lock_timeout = '1s';
set local statement_timeout = '15s';

create index if not exists marketplace_listings_category_recent_idx
  on public.marketplace_listings (department, featured desc, created_at desc)
  where status = 'active' and overview_eligible;

create index if not exists marketplace_listings_category_facets_idx
  on public.marketplace_listings (department, subcategory_group, subcategory_fine)
  include (content_rating)
  where status = 'active' and overview_eligible;
