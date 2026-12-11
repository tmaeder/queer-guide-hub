-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797000002 with no repo file — the signature of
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
-- Only the service-role endpoint can call this function; verified account addresses live in auth.users.
-- Keep the explicit admin actor check and fixed search_path while resolving that private address.
alter function public.staff_reply_prepare(uuid,uuid,text,uuid,text) security definer;
revoke all on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) to service_role;;
