-- CLI runs statements outside a transaction, so apply bounded session settings.
set lock_timeout = '1s';
set statement_timeout = '15s';

-- Exact safe/in-stock counts otherwise visit thousands of wide heap rows.
create index if not exists marketplace_listings_public_instock_boutique_idx
  on public.marketplace_listings (featured desc, boutique_score desc nulls last)
  include (status)
  where status = 'active' and overview_eligible
    and content_rating in ('sfw', 'suggestive')
    and (availability is null or availability <> 'out_of_stock');

-- Department cover requests need only the first eight photos by score.
create index if not exists marketplace_listings_department_cover_score_idx
  on public.marketplace_listings (department, boutique_score desc nulls last)
  where status = 'active' and content_rating = 'sfw' and images is not null;

-- Attribution lookups by URL otherwise scan the full asset catalog.
create index if not exists image_assets_url_lookup_idx on public.image_assets using hash (url);

reset statement_timeout;
reset lock_timeout;
