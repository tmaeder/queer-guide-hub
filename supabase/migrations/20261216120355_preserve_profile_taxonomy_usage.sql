-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261216120355 with no repo file — the signature of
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
-- Profile classifications share taxonomy_terms but are not CMS editors.
do $migration$
declare definition text;
begin
  select pg_get_functiondef('api_private.assert_content_delete_unused(text,text,jsonb)'::regprocedure) into definition;
  definition:=replace(definition,'  -- Legacy ISO codes', $guard$
  if v_table='taxonomy_terms' then
    for v_ref in
      select c.relname as source,args[1] as "column"
      from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_proc p on p.oid=t.tgfoid
      cross join lateral (select string_to_array(encode(t.tgargs,'escape'),chr(92)||'000') as args) a
      where not t.tgisinternal and p.proname='validate_managed_classification'
        and args[2]=v_row->>'taxonomy'
    loop
      execute format('select exists(select 1 from public.%I where %I::text=$1)',v_ref.source,v_ref."column")
        into v_used using v_row->>'value';
      if v_used then raise exception 'Cannot delete: %.% still uses this term. Deactivate it instead.',
        v_ref.source,v_ref."column" using errcode='23503'; end if;
    end loop;
    if v_row->>'taxonomy'='pride_flag' and exists(
      select 1 from public.profiles where (v_row->>'value')=any(identity_flags)
    ) then raise exception 'Cannot delete: profiles still use this pride flag. Deactivate it instead.' using errcode='23503'; end if;
  end if;

  -- Legacy ISO codes$guard$);
  execute definition;
end $migration$;
;
