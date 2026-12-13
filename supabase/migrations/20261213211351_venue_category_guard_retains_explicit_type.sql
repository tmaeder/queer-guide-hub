-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213211351 with no repo file — the signature of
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
-- Keep a supported physical type when a coarse import attempts to overwrite it.
CREATE OR REPLACE FUNCTION public.resolve_venue_primary_category(p_name text,p_current text,p_categories text[],p_sources text[])
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE named text:=public.venue_explicit_name_category(p_name); target text; basis text;
BEGIN
  IF p_current='toilet' OR p_sources=ARRAY['refuge-restrooms'] THEN
    RETURN jsonb_build_object('category','toilet','basis','restroom_entity');
  END IF;
  IF cardinality(p_categories)=1 THEN
    target:=p_categories[1]; basis:='provider_type';
    -- Generic bar buckets cannot overturn the more specific physical type in its name.
    IF target='bar' AND named IN ('club','sauna','gym','hotel') THEN target:=named; basis:='explicit_subtype'; END IF;
  ELSIF cardinality(p_categories)>1 THEN
    IF named=ANY(p_categories) THEN target:=named; basis:='name_and_provider';
    ELSE RETURN jsonb_build_object('category',NULL,'basis','provider_conflict'); END IF;
  ELSIF named IS NOT NULL AND (named=p_current OR p_current IN ('bar','cafe','restaurant','other','cruising','club')) THEN
    IF named='sauna' AND lower(p_name) ~ '\mbathhouse\M' AND lower(p_name) !~ '\msauna\M' THEN
      RETURN jsonb_build_object('category',NULL,'basis','ambiguous_historic_name');
    END IF;
    target:=named; basis:='explicit_name';
  END IF;
  RETURN jsonb_build_object('category',target,'basis',coalesce(basis,'no_signal'));
END;
$$;


;
