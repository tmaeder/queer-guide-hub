set local lock_timeout='1s';
-- Both location context and locked saves reject same-region city twins.
-- Match the exact trimmed expression. Region comparison remains null-safe.
create index if not exists cities_review_twin_idx
  on public.cities (country_id, lower(btrim(name))) include (id, region_code)
  where duplicate_of_id is null and shell_status = 'real';
