-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213210758 with no repo file — the signature of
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
-- Retract generated category claims after a supported category correction.
CREATE OR REPLACE FUNCTION public.venue_category_description(p_name text,p_description text,p_previous text,p_category text,p_city text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE tail text; previous_pattern text; label text; article text:='a';
BEGIN
  IF p_description IS NULL OR p_previous IS NULL OR p_previous=p_category
    OR length(p_description)>1200 OR left(p_description,length(p_name))<>p_name THEN RETURN p_description; END IF;
  tail:=lower(ltrim(substr(p_description,length(p_name)+1)));
  previous_pattern:=CASE p_previous
    WHEN 'bar' THEN 'bars?' WHEN 'club' THEN '(night ?clubs?|clubs?)'
    WHEN 'cafe' THEN '(cafes?|cafés?)' WHEN 'restaurant' THEN 'restaurants?'
    WHEN 'sauna' THEN '(saunas?|bathhouses?)' WHEN 'hotel' THEN '(hotels?|hostels?)'
    WHEN 'gym' THEN 'gyms?' WHEN 'shop' THEN '(shops?|stores?)'
    WHEN 'other' THEN '(venues?|places?)' WHEN 'event-venue' THEN 'event venues?'
    WHEN 'cruising' THEN 'cruising (spots?|areas?|locations?)'
    WHEN 'theater' THEN '(theaters?|theatres?)' WHEN 'gallery' THEN 'galler(y|ies)'
    WHEN 'community_center' THEN 'community cent(er|re)s?' WHEN 'salon' THEN 'salons?'
    WHEN 'outdoor' THEN 'outdoor places?' WHEN 'toilet' THEN '(restrooms?|toilets?)' END;
  IF previous_pattern IS NULL THEN RETURN p_description; END IF;
  IF NOT (
    tail ~ ('^is (a|an) '||previous_pattern||' (in|at) ')
    OR (tail ~ '^is listed (by .{1,80} under|under) ' AND tail ~ ('\m'||previous_pattern||'\M'))
    OR (tail ~ '(described as|gathering spot|welcoming space|popular lgbtq|gathering place|safe and inclusive|serves as a gathering)'
      AND tail ~ ('\m'||previous_pattern||'\M'))
  ) THEN RETURN p_description; END IF;
  label:=CASE p_category
    WHEN 'bar' THEN 'bar' WHEN 'club' THEN 'club' WHEN 'cafe' THEN 'café'
    WHEN 'restaurant' THEN 'restaurant' WHEN 'hotel' THEN 'hotel' WHEN 'sauna' THEN 'sauna'
    WHEN 'gym' THEN 'gym' WHEN 'shop' THEN 'shop' WHEN 'community_center' THEN 'community center'
    WHEN 'event-venue' THEN 'event venue' WHEN 'outdoor' THEN 'outdoor place'
    WHEN 'theater' THEN 'theater' WHEN 'gallery' THEN 'gallery' WHEN 'salon' THEN 'salon'
    WHEN 'toilet' THEN 'restroom' ELSE 'venue' END;
  IF p_category IN ('event-venue','outdoor') THEN article:='an'; END IF;
  RETURN p_name||' is '||article||' '||label||CASE WHEN nullif(btrim(p_city),'') IS NOT NULL THEN ' in '||btrim(p_city) ELSE '' END||'.';
END;
$$;

CREATE OR REPLACE FUNCTION public.repair_venue_category_description()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE fixed text; previous text;
BEGIN
  IF auth.uid() IS NOT NULL
    OR NEW.enrichment_status->'category_reconcile'->>'status' IS DISTINCT FROM 'applied'
    OR (coalesce(NEW.enrichment_status->'category_backfill' ? 'decided_at',false)
      AND coalesce(NEW.enrichment_status->'category_backfill'->>'decided_by','human')<>'internal')
  THEN RETURN NEW; END IF;
  previous:=NEW.enrichment_status->'category_reconcile'->>'from';
  fixed:=public.venue_category_description(NEW.name,NEW.description,previous,NEW.category,NEW.city);
  IF fixed IS DISTINCT FROM NEW.description THEN
    IF NOT coalesce(NEW.enrichment_status ? 'category_description_repair',false) THEN
      NEW.enrichment_status:=jsonb_set(coalesce(NEW.enrichment_status,'{}'::jsonb),'{category_description_repair}',
        jsonb_build_object('from',NEW.description,'translations',NEW.description_i18n,
          'to',fixed,'source','category_consistency','repaired_at',now()));
    END IF;
    NEW.description:=fixed;
    NEW.description_i18n:='{}'::jsonb;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.repair_venue_category_description() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_venue_category_description BEFORE INSERT OR UPDATE OF category,description ON public.venues
FOR EACH ROW EXECUTE FUNCTION public.repair_venue_category_description();
;
