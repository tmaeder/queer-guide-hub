BEGIN;
SET LOCAL lock_timeout = '5s';

-- The shared resolver trusts its actor and remains service-only. CMS callers
-- get the same identity matching through an entry point checked against City RLS.
CREATE OR REPLACE FUNCTION api_private.admin_city_resolve_or_create(
  p_name text,
  p_country_id uuid DEFAULT NULL,
  p_region_hint text DEFAULT NULL,
  p_lat numeric DEFAULT NULL,
  p_lng numeric DEFAULT NULL,
  p_wikidata_qid text DEFAULT NULL,
  p_source_slug text DEFAULT 'admin-cms',
  p_actor text DEFAULT 'admin'
) RETURNS TABLE (
  city_id uuid, action text, match_type text, confidence numeric, reason text, candidates jsonb
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF auth.uid() IS NULL OR api_private.has_role_jwt('admin'::public.app_role) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_actor IS NULL OR p_source_slug IS NULL
     OR (p_actor, p_source_slug) NOT IN (
       ('admin', 'admin-cms'), ('table-import', 'admin-table-import')
     ) THEN
    RAISE EXCEPTION 'Invalid city creation source' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY SELECT * FROM public.city_resolve_or_create(
    p_name => p_name, p_country_id => p_country_id, p_region_hint => p_region_hint,
    p_lat => p_lat, p_lng => p_lng, p_wikidata_qid => p_wikidata_qid,
    p_source_slug => p_source_slug, p_actor => p_actor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_city_resolve_or_create(
  p_name text,
  p_country_id uuid DEFAULT NULL,
  p_region_hint text DEFAULT NULL,
  p_lat numeric DEFAULT NULL,
  p_lng numeric DEFAULT NULL,
  p_wikidata_qid text DEFAULT NULL,
  p_source_slug text DEFAULT 'admin-cms',
  p_actor text DEFAULT 'admin'
) RETURNS TABLE (
  city_id uuid, action text, match_type text, confidence numeric, reason text, candidates jsonb
) LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $function$
  SELECT * FROM api_private.admin_city_resolve_or_create(
    p_name, p_country_id, p_region_hint, p_lat, p_lng, p_wikidata_qid, p_source_slug, p_actor
  );
$function$;

REVOKE ALL ON FUNCTION api_private.admin_city_resolve_or_create(text,uuid,text,numeric,numeric,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_city_resolve_or_create(text,uuid,text,numeric,numeric,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api_private.admin_city_resolve_or_create(text,uuid,text,numeric,numeric,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_city_resolve_or_create(text,uuid,text,numeric,numeric,text,text,text) TO authenticated;
COMMIT;
