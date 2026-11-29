-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795958061 with no repo file — the signature of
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
-- Empty optional source codes must fall back to a populated country name.
DO $fix$
DECLARE d text;old_expr text:=$old$coalesce(v_loc->>'country_code', v_loc->>'countryCode', v_loc->>'country', v_norm->>'country')$old$;
new_expr text:=$new$coalesce(nullif(btrim(v_loc->>'country_code'),''), nullif(btrim(v_loc->>'countryCode'),''), nullif(btrim(v_loc->>'country'),''), nullif(btrim(v_norm->>'country'),''))$new$;
BEGIN
 d:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 IF strpos(d,new_expr)>0 THEN RETURN;END IF;
 IF strpos(d,old_expr)=0 THEN RAISE EXCEPTION 'Event country lookup contract changed';END IF;
 EXECUTE replace(d,old_expr,new_expr);
END $fix$;
;
