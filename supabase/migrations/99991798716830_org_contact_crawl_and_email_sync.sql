-- No-op. This version is a duplicate of 99991798711043_org_contact_crawl_and_email_sync.
--
-- Two renumbers of one migration both landed on main (fa3fe872cf, 22af49cf68)
-- and db push applied both versions to prod on 2026-12-31. The body was fully
-- idempotent, so the second run changed nothing. The file must stay because
-- this version is recorded in supabase_migrations.schema_migrations, and
-- check-migration-drift fails on an applied version with no repo file.
-- Emptied so a rebuild from zero runs the backfill and schedule once, from
-- 99991798711043.
select 1;
