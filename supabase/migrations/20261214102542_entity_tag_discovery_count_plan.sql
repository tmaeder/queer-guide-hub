-- Count canonical arrays used by filters; avoid per-assignment entity lookups.
SET LOCAL lock_timeout='2s';
CREATE INDEX IF NOT EXISTS entity_tag_venue_discovery ON public.venues(id) INCLUDE(tags,safety_gated,category)
 WHERE closed_at IS NULL AND duplicate_of_id IS NULL AND review_status IS DISTINCT FROM 'archived' AND cardinality(tags)>0;
CREATE OR REPLACE FUNCTION api_private.entity_tag_options(p_entity_type text,p_facet text DEFAULT NULL)
RETURNS TABLE(slug text,name text,facet text,is_adult boolean,entity_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH visible AS MATERIALIZED (
   SELECT 'event' type,e.id,e.tags FROM public.events e WHERE p_entity_type='event' AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review')
     AND cardinality(e.tags)>0 AND coalesce(e.end_date,e.start_date)>=now() AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   UNION ALL
   SELECT 'venue',v.id,v.tags FROM public.venues v WHERE p_entity_type='venue' AND v.closed_at IS NULL AND v.duplicate_of_id IS NULL
     AND cardinality(v.tags)>0 AND v.review_status IS DISTINCT FROM 'archived' AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL) AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   UNION ALL
   SELECT 'organization',o.id,o.tags FROM public.organizations o WHERE p_entity_type='organization' AND o.status='active' AND o.duplicate_of_id IS NULL
     AND cardinality(o.tags)>0 AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
 ), counts AS MATERIALIZED (
   SELECT s.slug,count(DISTINCT v.id) entity_count FROM visible v
   CROSS JOIN LATERAL unnest(v.tags) s(slug) GROUP BY s.slug
 )
 SELECT t.slug,t.name,public.entity_tag_facet(t.id),(t.is_adult AND NOT coalesce(k.public_without_18,false)),c.entity_count
 FROM counts c JOIN public.unified_tags t ON t.slug=c.slug AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE (p_facet IS NULL OR public.entity_tag_facet(t.id)=p_facet)
   AND (t.is_sensitive IS NOT TRUE OR k.enabled OR auth.uid() IS NOT NULL)
 ORDER BY c.entity_count DESC,t.name LIMIT 300;
$$;

