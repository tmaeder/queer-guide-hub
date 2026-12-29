-- Public title searches also cover past dates missing from the discovery index.
set local lock_timeout = '3s';
create index if not exists events_public_title_trgm_idx
  on public.events using gin (title extensions.gin_trgm_ops)
  where is_public and duplicate_of_id is null;
