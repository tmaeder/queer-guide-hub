-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991798623018 with no repo file — the signature of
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
-- Two probes can describe the same URL failure differently. Keep 410s,
-- provider reports and explicit closure notices distinct.
create function api_private.directory_alert_key(evidence text) returns text
language sql immutable strict security invoker set search_path='' as $$
 select string_agg(distinct reason,E'\n' order by reason)
 from (select regexp_replace(line,'^Website (check failed|returned 404): (https?://[^[:space:]]+)$','Website unreachable: \2') reason
       from unnest(string_to_array(evidence,E'\n')) as r(line)) x
$$;

revoke all on function api_private.directory_alert_key(text) from public,anon,authenticated;

do $migration$
declare previous text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 updated text;
begin
 updated:=replace(previous,$old$q.details->>'evidence'=c.evidence and coalesce(q.resolved_at,q.created_at)$old$,
   $new$api_private.directory_alert_key(q.details->>'evidence')=api_private.directory_alert_key(c.evidence) and coalesce(q.resolved_at,q.created_at)$new$);
 if previous=updated then raise exception 'Unexpected watch definition';end if;
 execute updated;
end $migration$;
