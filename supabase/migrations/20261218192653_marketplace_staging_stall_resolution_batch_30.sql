-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261218192653 with no repo file — the signature of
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
update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('set statement_timeout=''110s''; select api_private.resolve_marketplace_staging_stalls(30,false);'::text))
 where slug = 'marketplace_staging_stall_resolution';

select cron.schedule('marketplace_staging_stall_resolution', '*/3 * * * *',
  $c$set statement_timeout='110s'; select api_private.resolve_marketplace_staging_stalls(30,false);$c$);

do $verify$
begin
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'marketplace_staging_stall_resolution' and a.enabled and j.active
                   and j.schedule = a.schedule and j.command like '%resolve_marketplace_staging_stalls(30,false)%') then
    raise exception 'recurring job missing or out of step with its registry row';
  end if;
end $verify$;;
