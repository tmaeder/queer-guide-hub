CREATE OR REPLACE FUNCTION public.normalize_event_taxonomy()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.event_type := lower(btrim(coalesce(NEW.event_type, '')));
  IF NEW.event_type = '' OR NOT EXISTS (
    SELECT 1 FROM public.event_types t WHERE t.slug = NEW.event_type
  ) THEN
    NEW.event_type := 'other';
  END IF;

  -- Empty arrays already match both normalizers' output. Recheck populated
  -- arrays on every write because reference data can change.
  IF cardinality(NEW.target_groups) > 0 THEN
    NEW.target_groups := public.normalize_event_target_groups(NEW.target_groups);
  END IF;

  IF cardinality(NEW.accessibility_attributes) > 0 THEN
    NEW.accessibility_attributes :=
      public.normalize_event_accessibility(NEW.accessibility_attributes);
  END IF;

  IF NEW.age_restriction IS NOT NULL THEN
    -- Read before the column is reduced to a plain limit; repeated text is not added twice.
    IF position(lower(public.conditional_age_rule(NEW.age_restriction)) in lower(coalesce(NEW.admission_rules, ''))) = 0 THEN
      NEW.admission_rules := concat_ws(CASE WHEN btrim(NEW.admission_rules) ~ '[.!?]$' THEN ' ' ELSE '. ' END,
        nullif(btrim(NEW.admission_rules), ''), public.conditional_age_rule(NEW.age_restriction));
    END IF;
    NEW.age_restriction := public.normalize_age_restriction(NEW.age_restriction);
  END IF;

  RETURN NEW;
END;
$function$
;
