-- Every emitted signal requires name similarity of at least 0.3. Use the name
-- index for candidates, and compare addresses only on that set.
CREATE OR REPLACE FUNCTION public.find_lavenderatlas_venue_candidates(p_item jsonb)
RETURNS jsonb
LANGUAGE sql
SET search_path = ''
AS $function$
  WITH input AS MATERIALIZED (
    SELECT nullif(public.normalize_name(p_item->>'name'), '') AS name_key,
           nullif(public.normalize_address(p_item->'location'->>'address'), '') AS address_key,
           (p_item->'location'->>'lat')::numeric AS lat,
           (p_item->'location'->>'lng')::numeric AS lng,
           p_item->'location'->>'country' AS country
  ), blocked AS MATERIALIZED (
    SELECT v.id, v.city,
           coalesce(c.code, CASE WHEN v.country ~ '^[A-Z]{2}$' THEN v.country END) AS country,
           extensions.similarity(v.name_normalized, i.name_key)::numeric AS name_score,
           CASE WHEN i.address_key IS NOT NULL
                THEN extensions.similarity(v.address_normalized, i.address_key)::numeric
                ELSE 0 END AS address_score,
           CASE WHEN i.lat IS NOT NULL AND i.lng IS NOT NULL
                  AND v.latitude IS NOT NULL AND v.longitude IS NOT NULL
                THEN public.haversine_m(i.lat, i.lng, v.latitude, v.longitude)
           END AS distance_m
    FROM input i
    JOIN public.venues v ON v.name_normalized OPERATOR(extensions.%) i.name_key
    LEFT JOIN public.countries c ON c.id = v.country_id
    WHERE v.duplicate_of_id IS NULL
      AND (coalesce(c.code, CASE WHEN v.country ~ '^[A-Z]{2}$' THEN v.country END) IS NULL
           OR coalesce(c.code, v.country) = i.country)
  ), selected AS MATERIALIZED (
    (SELECT * FROM blocked ORDER BY name_score DESC, distance_m NULLS LAST, id LIMIT 100)
    UNION (SELECT * FROM blocked WHERE address_score >= .3
           ORDER BY address_score DESC, distance_m NULLS LAST, id LIMIT 100)
    UNION (SELECT * FROM blocked WHERE distance_m < 1500 ORDER BY distance_m, id LIMIT 100)
  ), signals AS (
    SELECT id AS entity_id, city, country, 'name_proximity'::text AS match_type,
           name_score AS score, distance_m
    FROM selected WHERE name_score >= .3 AND (distance_m IS NULL OR distance_m < 1500)
    UNION ALL
    SELECT id, city, country, 'address_name_proximity', (name_score + address_score) / 2, distance_m
    FROM selected WHERE name_score >= .3 AND address_score >= .3
  ), best AS (
    SELECT DISTINCT ON (entity_id) * FROM signals ORDER BY entity_id, score DESC
  )
  SELECT coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb)
  FROM (SELECT * FROM best ORDER BY score DESC, distance_m NULLS LAST, entity_id LIMIT 10) b
$function$;
