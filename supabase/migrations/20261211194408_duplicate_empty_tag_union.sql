-- Recovered verbatim from the live migration ledger; already applied to production.
-- Empty tag unions remain arrays; never write SQL NULL to required tags.
CREATE OR REPLACE FUNCTION public.merge_gap_patch(entity_type text, survivor jsonb, donor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE COST 10000
 SET search_path TO ''
AS $function$
DECLARE patch jsonb := '{}'::jsonb; k text; filled jsonb; d jsonb := donor;
BEGIN
  IF jsonb_typeof(survivor) <> 'object' OR jsonb_typeof(donor) <> 'object' THEN RETURN patch; END IF;
  IF donor->>'review_status' IN ('rejected','needs_review','pending_review') OR donor->>'verification_status' = 'rejected'
     OR donor->>'safety_gated' = 'true' THEN RETURN patch; END IF;
  -- A pair is atomic, in range, and never spliced onto a partial existing pair.
  IF NOT (public.merge_gap_empty(survivor->'latitude') AND public.merge_gap_empty(survivor->'longitude')
    AND jsonb_typeof(donor->'latitude') = 'number' AND jsonb_typeof(donor->'longitude') = 'number') THEN
    d := d - 'latitude' - 'longitude';
  ELSIF (donor->>'latitude')::numeric NOT BETWEEN -90 AND 90 OR
        (donor->>'longitude')::numeric NOT BETWEEN -180 AND 180 THEN
    d := d - 'latitude' - 'longitude';
  END IF;
  IF NOT public.merge_gap_empty(survivor->'country_id') AND NOT public.merge_gap_empty(donor->'country_id')
    AND survivor->'country_id' <> donor->'country_id' THEN
    d := d - 'latitude' - 'longitude' - 'address' - 'postal_code' - 'timezone';
  END IF;
  FOREACH k IN ARRAY public.merge_gap_fields(entity_type) LOOP
    IF NOT survivor ? k OR NOT d ? k THEN CONTINUE; END IF;
    IF k IN ('website','website_url','wikipedia_url','official_website','ticket_url','booking_url','image_url')
      AND (jsonb_typeof(d->k) <> 'string' OR d->>k !~* '^https?://[^[:space:]/]+') THEN CONTINUE; END IF;
    IF k IN ('email','contact_email') AND (jsonb_typeof(d->k) <> 'string' OR d->>k !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN CONTINUE; END IF;
    IF k IN ('website','website_url') AND donor->>'url_status' IN ('dead','blocked','404','410') THEN CONTINUE; END IF;
    IF k IN ('images','image_url','image_attribution') AND donor->>'image_flagged'='true' THEN CONTINUE; END IF;
    IF k='images' THEN
      IF jsonb_typeof(d->k)<>'array' THEN CONTINUE; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(d->k) x WHERE jsonb_typeof(x)<>'string' OR x#>>'{}' !~* '^https?://[^[:space:]/]+') THEN CONTINUE; END IF;
    END IF;
    IF k IN ('social','social_links','description_i18n') AND jsonb_typeof(d->k)='object' THEN
      d:=jsonb_set(d,ARRAY[k],coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(d->k)
        WHERE jsonb_typeof(value)='string' AND btrim(value#>>'{}')<>''
        AND (k='description_i18n' OR value#>>'{}' ~* '^https?://[^[:space:]/]+')),'{}'));
    END IF;
    IF k IN ('hours','social','social_links','description_i18n') AND jsonb_typeof(d->k) <> 'object' THEN CONTINUE; END IF;
    IF k NOT IN ('latitude','longitude','images','tags','hours','social','social_links','description_i18n')
      AND jsonb_typeof(d->k) <> 'string' THEN CONTINUE; END IF;
    IF k='image_attribution' AND NOT public.merge_gap_empty(survivor->'image_url')
      AND survivor->'image_url' IS DISTINCT FROM d->'image_url' THEN CONTINUE; END IF;
    if k='tags' then
      if jsonb_typeof(d->k)<>'array' or exists(select 1 from jsonb_array_elements(d->k) x where jsonb_typeof(x)<>'string') then continue; end if;
      select coalesce(jsonb_agg(value order by value),'[]'::jsonb) into filled from (select distinct value from jsonb_array_elements(
        case when jsonb_typeof(survivor->k)='array' then survivor->k else '[]' end || (d->k))) tags;
    else filled := public.merge_gap_fill(survivor->k, d->k); end if;
    IF filled IS DISTINCT FROM survivor->k THEN patch := patch || jsonb_build_object(k, filled); END IF;
  END LOOP;
  RETURN patch;
END;
$function$
;


