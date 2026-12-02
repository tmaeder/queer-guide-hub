-- Department crawler lists retain active and legacy-null statuses. The existing
-- active-only department index cannot serve that query; its ordered LIMIT scans
-- unrelated primary-key rows. Bound the writer lock for this small B-tree build.
set local lock_timeout = '1s';
set local statement_timeout = '5s';

create index if not exists marketplace_listings_department_id_idx
  on public.marketplace_listings (department, id);
