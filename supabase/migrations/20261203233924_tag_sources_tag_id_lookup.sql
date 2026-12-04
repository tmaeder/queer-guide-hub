-- The public-citation partial index cannot serve verified editorial lookups.
-- Keep source checks bounded to the current tag, including private citations.
create index if not exists tag_sources_tag_id_idx on public.tag_sources(tag_id);
