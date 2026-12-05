-- Match the public researched-guide lookup's JSON source filter and stable
-- ordering. Full expression index also supports parameterized/generic plans.
set local lock_timeout = '1s';
set local statement_timeout = '45s';
create index if not exists cities_researched_guides_lookup_idx
  on public.cities ((field_provenance->'description'->>'source'),name,slug);
