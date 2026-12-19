-- The Douglas (Illinois) placeholder shell kept one venue after
-- 20261219160208: "The Dunes Resort LGBTQIA+", a merged-away duplicate of
-- "Dunes Resort" (Saugatuck, Michigan; its own coordinates 42.638/-86.211 are
-- there too). A merged row still counts as content, so it kept the shell out of
-- the archiver. It follows its survivor's city. Guarded on both rows' state.
set local lock_timeout = '5s';

update public.venues d
   set city_id = s.city_id,
       enrichment_status = coalesce(d.enrichment_status, '{}'::jsonb) || jsonb_build_object('city_queue_relink', jsonb_build_object(
         'by', 'migration:99991797720000', 'from', d.city_id, 'reason', 'merged duplicate follows its survivor''s city'))
  from public.venues s
 where d.id = '2a4c3828-26f2-4b78-98eb-2b748f1bae50'
   and d.duplicate_of_id = s.id
   and d.city_id = 'd9e00e06-cc5b-451c-ba51-1b304313d735'
   and s.city_id is not null;
