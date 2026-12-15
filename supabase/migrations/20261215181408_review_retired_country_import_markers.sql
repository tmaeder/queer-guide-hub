-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215181408 with no repo file — the signature of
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
-- Existing retired utility terms must not be proposed as new vocabulary.
-- Keep exact country equality and every source/record/hold guard in place.
set local lock_timeout='5s';
do $retired$
declare d text;
 declaration_anchor text:='declare e jsonb;c jsonb;';
 lookup_anchor text:=$a$if c is null or c->>'duplicate_of_id' is not null$a$;
 exclusion_anchor text:='or exists(select 1 from public.unified_tags where slug=p_label)';
 proof_anchor text:=$a$'record_hash',md5(e::text),'country_hash',md5(c::text)$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.redundant_country_import_marker(text,uuid,text,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,declaration_anchor,'')))/length(declaration_anchor)<>1
  or (length(d)-length(replace(d,lookup_anchor,'')))/length(lookup_anchor)<>1
  or (length(d)-length(replace(d,exclusion_anchor,'')))/length(exclusion_anchor)<>1
  or (length(d)-length(replace(d,proof_anchor,'')))/length(proof_anchor)<>1
 then raise exception 'Country import marker contract changed';end if;
 d:=replace(d,declaration_anchor,'declare e jsonb;c jsonb;t public.unified_tags;');
 d:=replace(d,lookup_anchor,$a$if p_lock then select * into t from public.unified_tags where slug=p_label for share skip locked;
 else select * into t from public.unified_tags where slug=p_label;end if;
 if t.id is null and exists(select 1 from public.unified_tags where slug=p_label) then return null;end if;
 if t.id is not null and not coalesce(t.status='deprecated' and t.publication_role='utility'
  and t.merged_into_id is null and not t.restoration_review_required and nullif(btrim(t.deprecation_reason),'') is not null
  and not(coalesce(t.enrichment_status,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']),false)
 then return null;end if;
 if c is null or c->>'duplicate_of_id' is not null$a$);
 d:=replace(d,exclusion_anchor,'');
 execute replace(d,proof_anchor,proof_anchor||$a$,'retired_tag_hash',case when t.id is not null then md5(to_jsonb(t)::text) end$a$);
end $retired$;

;

