-- Bound catalog locks; preserve filter-count queries and role visibility.
set lock_timeout = '1s';
set statement_timeout = '15s';

create index if not exists venues_public_kink_tags_idx
  on public.venues using gin (tags)
  where duplicate_of_id is null and closed_at is null;

create index if not exists events_public_kink_tags_idx
  on public.events using gin (tags)
  where status = 'active' and duplicate_of_id is null;

create index if not exists marketplace_listings_public_category_count_idx
  on public.marketplace_listings (department) include (status, content_rating)
  where status = 'active' and overview_eligible;

create index if not exists events_public_dataset_count_idx
  on public.events (safety_gated)
  where duplicate_of_id is null;

reset statement_timeout;
reset lock_timeout;
