-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261129132640 with no repo file — the signature of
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
-- Classification needs only this reason, not the full automation evidence.
SET LOCAL lock_timeout='3s';
ALTER TABLE public.admin_review_automation_jobs
 ADD COLUMN review_block_reason text GENERATED ALWAYS AS (outcome->>'reason') STORED;
ALTER TABLE public.admin_review_automation_jobs SET (
 autovacuum_vacuum_scale_factor=0.02,
 autovacuum_vacuum_threshold=100,
 autovacuum_analyze_scale_factor=0.02,
 autovacuum_analyze_threshold=100
);
;
