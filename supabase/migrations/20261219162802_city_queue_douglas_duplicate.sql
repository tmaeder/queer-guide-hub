-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261219162802 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
set local lock_timeout = '5s';

update public.venues d
   set city_id = s.city_id,
       enrichment_status = coalesce(d.enrichment_status, '{}'::jsonb) || jsonb_build_object('city_queue_relink', jsonb_build_object(
         'by', 'migration:99991797720000', 'from', d.city_id, 'reason', 'merged duplicate follows its survivor''s city'))
  from public.venues s
 where d.id = '2a4c3828-26f2-4b78-98eb-2b748f1bae50'
   and d.duplicate_of_id = s.id
   and d.city_id = 'd9e00e06-cc5b-451c-ba51-1b304313d735'
   and s.city_id is not null;;
