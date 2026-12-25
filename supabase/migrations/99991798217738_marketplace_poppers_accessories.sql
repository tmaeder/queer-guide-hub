-- Marketplace: a "Sniffers & accessories" fine bucket under Intimacy -> Poppers,
-- so sniffers, double caps and bottle stations no longer share one list with
-- the bottles themselves.
--
-- The browse tree is read from taxonomy_terms at runtime; the TS fallback in
-- src/lib/marketplaceTaxonomy.ts and src/config/referenceTaxonomySeeds.json
-- carry the same row.
--
-- Listing assignment is data, done separately on prod (CI replays this file
-- against a schema-only database, where there are no listings to move).

insert into public.taxonomy_terms (id, taxonomy, value, name, metadata, parent_id, sort_order)
select '5f0c2a7e-9d41-4b8a-8e3c-1a6b7d2f4c90'::uuid, 'marketplace_browse', 'fine:poppers_accessories',
       'Sniffers & accessories', '{}'::jsonb, g.id, 0
from public.taxonomy_terms g
where g.taxonomy = 'marketplace_browse' and g.value = 'group:poppers'
on conflict do nothing;
