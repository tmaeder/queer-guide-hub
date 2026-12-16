-- CMS country and city pickers supply the selected country's display name.
-- Events stores ISO2; convert only the name belonging to the explicit FK.
-- Other text and conflicting codes still reach existing geography guards/constraints.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION api_private.normalize_event_country_code()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $function$
DECLARE country_name text; country_code text;
BEGIN
  IF NEW.country_id IS NOT NULL AND NEW.country IS NOT NULL THEN
    SELECT c.name, c.code INTO country_name, country_code
    FROM public.countries c WHERE c.id = NEW.country_id;
    IF lower(btrim(NEW.country)) = lower(country_name) THEN
      NEW.country := country_code;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION api_private.normalize_event_country_code() FROM PUBLIC, anon, authenticated;

-- Run before geographic derivation interprets the country text.
DROP TRIGGER IF EXISTS a00_event_country_code ON public.events;
CREATE TRIGGER a00_event_country_code
BEFORE INSERT OR UPDATE OF country, country_id ON public.events
FOR EACH ROW EXECUTE FUNCTION api_private.normalize_event_country_code();

-- Exercise the actual trigger without changing any content or country records.
CREATE TEMP TABLE event_country_code_probe (country_id uuid, country text) ON COMMIT DROP;
CREATE TRIGGER normalize_country_probe BEFORE INSERT OR UPDATE ON event_country_code_probe
FOR EACH ROW EXECUTE FUNCTION api_private.normalize_event_country_code();
DO $verify$
DECLARE reference record; actual text;
BEGIN
  SELECT id, name, code INTO reference FROM public.countries
  WHERE code ~ '^[A-Z]{2}$' AND lower(name) <> lower(code) ORDER BY code LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Country reference required to verify Event normalization'; END IF;
  INSERT INTO event_country_code_probe VALUES (reference.id, reference.name) RETURNING country INTO actual;
  IF actual IS DISTINCT FROM reference.code THEN RAISE EXCEPTION 'Country name not normalized on insert'; END IF;
  UPDATE event_country_code_probe SET country = '  ' || upper(reference.name) || '  ' RETURNING country INTO actual;
  IF actual IS DISTINCT FROM reference.code THEN RAISE EXCEPTION 'Country name not normalized on update'; END IF;
  UPDATE event_country_code_probe SET country = 'UNKNOWN-COUNTRY' RETURNING country INTO actual;
  IF actual IS DISTINCT FROM 'UNKNOWN-COUNTRY' THEN RAISE EXCEPTION 'Unknown country text silently changed'; END IF;
  UPDATE event_country_code_probe SET country = 'ZZ' RETURNING country INTO actual;
  IF actual IS DISTINCT FROM 'ZZ' THEN RAISE EXCEPTION 'Conflicting ISO code silently changed'; END IF;
  UPDATE event_country_code_probe SET country = reference.code RETURNING country INTO actual;
  IF actual IS DISTINCT FROM reference.code THEN RAISE EXCEPTION 'Existing ISO code changed'; END IF;
  UPDATE event_country_code_probe SET country_id = NULL, country = reference.name RETURNING country INTO actual;
  IF actual IS DISTINCT FROM reference.name THEN RAISE EXCEPTION 'Country without reference silently changed'; END IF;
END $verify$;
COMMIT;
