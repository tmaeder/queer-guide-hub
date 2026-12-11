-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211185242 with no repo file — the signature of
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
-- Preserve byte-identical normalization, avoiding per-row search-path plan invalidation.
CREATE OR REPLACE FUNCTION public.dedup_despace(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p,''))), '[^a-z0-9]', '', 'g');
$function$
;
CREATE OR REPLACE FUNCTION public.dedup_core_tokens(p_name text, p_city text DEFAULT NULL::text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT t ORDER BY t), '{}'::text[])
  FROM pg_catalog.unnest(pg_catalog.string_to_array(
         pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p_name,''))), '[^a-z0-9]+', ' ', 'g')),
         ' ')) AS t
  WHERE t <> ''
    AND t <> ALL (ARRAY[
      'the','a','an','and','of','der','die','das','den','dem','des','ein','eine','und',
      'le','la','les','el','los','las','il','lo','un','une','di','da',
      'bar','club','pub','lounge','bistro','sauna','spa','cafe','coffee','kaffee',
      'restaurant','hotel','hostel','inn','disco','disko','nightclub','kino','cinema',
      'shop','store','sex','gay','lgbt','lgbtq','queer','mens','boys'
    ]::text[])
    AND t <> ALL (coalesce(
      (SELECT pg_catalog.array_agg(ct) FROM pg_catalog.unnest(pg_catalog.string_to_array(
         pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p_city,''))), '[^a-z0-9]+', ' ', 'g')),
         ' ')) ct WHERE ct <> ''), '{}'::text[]));
$function$
;
CREATE OR REPLACE FUNCTION public.normalize_name(n text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT pg_catalog.btrim(pg_catalog.regexp_replace(
    pg_catalog.lower(extensions.unaccent(coalesce(n,''))),
    '[^a-z0-9]+', ' ', 'g'));
$function$
;
CREATE OR REPLACE FUNCTION public.dedup_house_number(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT (pg_catalog.regexp_match(pg_catalog.lower(extensions.unaccent(coalesce(p,''))), '(\d+)'))[1];
$function$
;
CREATE OR REPLACE FUNCTION public.dedup_street_key(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT public.dedup_despace(
    pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p,''))), '[0-9]', '', 'g'));
$function$
;
alter function api_private.cache_content_identity(text,jsonb) set jit='off';
alter function api_private.backfill_content_identity(text,integer) set jit='off';
alter function api_private.run_dedup_truth_sweep(text,text,integer) set jit='off';
-- The provider key has no unqualified references and can be inlined safely.
alter function api_private.provider_identity_key(text) reset search_path;
;
