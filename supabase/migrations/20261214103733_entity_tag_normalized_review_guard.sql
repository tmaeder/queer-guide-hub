-- Normalize scope before review authorization and entity visibility checks.
CREATE OR REPLACE FUNCTION api_private.entity_tag_assignment_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_type text:=lower(btrim(CASE WHEN TG_OP='DELETE' THEN OLD.entity_type ELSE NEW.entity_type END));
BEGIN
 IF v_type IN ('event','events','venue','venues','organization','organizations')
   OR (TG_OP='UPDATE' AND lower(btrim(OLD.entity_type)) IN ('event','events','venue','venues','organization','organizations')) THEN
   IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
     AND current_user<>pg_catalog.pg_get_userbyid((SELECT relowner FROM pg_catalog.pg_class WHERE oid='public.unified_tag_assignments'::regclass))
     AND NOT coalesce(public.has_role_jwt('admin'),false) THEN
     RAISE EXCEPTION 'directory tag assignments require reviewed writer' USING ERRCODE='42501';
   END IF;
   IF TG_OP<>'DELETE' AND NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.id=NEW.tag_id AND t.status='active' AND t.merged_into_id IS NULL) THEN
     RAISE EXCEPTION 'directory assignment requires active canonical tag';
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.entity_tag_entity_visible(p_type text,p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE
 WHEN lower(btrim(p_type)) IN ('event','events') THEN EXISTS(SELECT 1 FROM public.events e WHERE e.id=p_id
   AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review')
   AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
 WHEN lower(btrim(p_type)) IN ('venue','venues') THEN EXISTS(SELECT 1 FROM public.venues v WHERE v.id=p_id
   AND v.duplicate_of_id IS NULL AND v.review_status IS DISTINCT FROM 'archived'
   AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL))
 WHEN lower(btrim(p_type)) IN ('organization','organizations') THEN EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_id
   AND o.status='active' AND o.duplicate_of_id IS NULL AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
 ELSE true END;
$$;
