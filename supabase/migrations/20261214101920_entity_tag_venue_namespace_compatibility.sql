-- Preserve established venue storage namespace and accept both directory spellings.
CREATE OR REPLACE FUNCTION api_private.entity_tags_after_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_type text:=CASE TG_TABLE_NAME WHEN 'events' THEN 'event' WHEN 'venues' THEN 'venue' ELSE 'organization' END;
 v_storage text;
 v_prior text:=coalesce(current_setting('app.entity_tag_sync',true),'');
BEGIN
 v_storage:=CASE WHEN v_type='venue' THEN 'venues' ELSE v_type END;
 IF v_prior='on' THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND NEW.tags IS NOT DISTINCT FROM OLD.tags
   AND NEW.enrichment_status->'tagging_v1' IS NOT DISTINCT FROM OLD.enrichment_status->'tagging_v1' THEN RETURN NULL; END IF;
 PERFORM set_config('app.entity_tag_sync','on',true);
 DELETE FROM public.unified_tag_assignments a USING public.unified_tags t
  WHERE a.tag_id=t.id AND a.entity_id=NEW.id AND a.entity_type IN (v_type,TG_TABLE_NAME)
    AND (NOT t.slug=ANY(coalesce(NEW.tags,'{}')) OR a.entity_type<>v_storage);
 INSERT INTO public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,assignment_context,evidence,reviewed_at)
 SELECT t.id,NEW.id,v_storage,
   CASE WHEN NEW.enrichment_status#>'{tagging_v1,manual_added}' ? t.slug THEN 'manual' WHEN NEW.enrichment_status#>'{tagging_v1,evidence}' ? t.slug THEN 'source-rule-v1' ELSE 'legacy' END,
   NEW.enrichment_status#>>ARRAY['tagging_v1','evidence',t.slug,'context'],
   NEW.enrichment_status#>ARRAY['tagging_v1','evidence',t.slug],CASE WHEN NEW.enrichment_status#>'{tagging_v1,manual_added}' ? t.slug THEN now() END
 FROM unnest(coalesce(NEW.tags,'{}')) s JOIN public.unified_tags t ON t.slug=s AND t.status='active' AND t.merged_into_id IS NULL
 ON CONFLICT(tag_id,entity_id,entity_type) DO UPDATE SET
   assignment_source=excluded.assignment_source,assignment_context=coalesce(excluded.assignment_context,unified_tag_assignments.assignment_context),
   evidence=coalesce(excluded.evidence,unified_tag_assignments.evidence),reviewed_at=excluded.reviewed_at
 WHERE unified_tag_assignments.reviewed_at IS NULL OR excluded.reviewed_at IS NOT NULL;
 IF v_type='venue' THEN
   DELETE FROM public.venue_tag_assignments a USING public.unified_tags t WHERE a.tag_id=t.id AND a.venue_id=NEW.id AND NOT t.slug=ANY(coalesce(NEW.tags,'{}'));
   INSERT INTO public.venue_tag_assignments(venue_id,tag_id)
     SELECT NEW.id,t.id FROM unnest(coalesce(NEW.tags,'{}')) s JOIN public.unified_tags t ON t.slug=s AND t.status='active'
     ON CONFLICT DO NOTHING;
 END IF;
 PERFORM set_config('app.entity_tag_sync',v_prior,true);
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION api_private.get_entity_tag_facets(p_entity_type text,p_entity_id uuid)
RETURNS TABLE(tag_id uuid,slug text,name text,facet text,context text,is_adult boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT DISTINCT t.id,t.slug,t.name,coalesce(a.evidence->>'facet',public.entity_tag_facet(t.id)),a.assignment_context,
   (t.is_adult AND NOT coalesce(k.public_without_18,false))
 FROM public.unified_tag_assignments a JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE a.entity_type IN (p_entity_type,p_entity_type||'s') AND a.entity_id=p_entity_id
 AND (t.is_sensitive IS NOT TRUE OR k.enabled OR auth.uid() IS NOT NULL)
 AND CASE p_entity_type
   WHEN 'event' THEN EXISTS(SELECT 1 FROM public.events e WHERE e.id=p_entity_id AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review') AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   WHEN 'venue' THEN EXISTS(SELECT 1 FROM public.venues v WHERE v.id=p_entity_id AND v.review_status IS DISTINCT FROM 'archived' AND v.duplicate_of_id IS NULL AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL) AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   WHEN 'organization' THEN EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_entity_id AND o.status='active' AND o.duplicate_of_id IS NULL AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   ELSE false END
 ORDER BY 4,3;
$$;

CREATE OR REPLACE FUNCTION api_private.entity_tag_options(p_entity_type text,p_facet text DEFAULT NULL)
RETURNS TABLE(slug text,name text,facet text,is_adult boolean,entity_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 WITH visible AS (
   SELECT 'event' type,e.id FROM public.events e WHERE p_entity_type='event' AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review')
     AND coalesce(e.end_date,e.start_date)>=now() AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   UNION ALL
   SELECT 'venue',v.id FROM public.venues v WHERE p_entity_type='venue' AND v.closed_at IS NULL AND v.duplicate_of_id IS NULL
     AND v.review_status IS DISTINCT FROM 'archived' AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL) AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   UNION ALL
   SELECT 'organization',o.id FROM public.organizations o WHERE p_entity_type='organization' AND o.status='active' AND o.duplicate_of_id IS NULL
     AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
 )
 SELECT t.slug,t.name,public.entity_tag_facet(t.id),(t.is_adult AND NOT coalesce(k.public_without_18,false)),count(DISTINCT v.id)
 FROM visible v JOIN public.unified_tag_assignments a ON a.entity_id=v.id AND a.entity_type IN (v.type,v.type||'s')
 JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE (p_facet IS NULL OR public.entity_tag_facet(t.id)=p_facet)
   AND (t.is_sensitive IS NOT TRUE OR k.enabled OR auth.uid() IS NOT NULL)
 GROUP BY t.id,k.public_without_18 ORDER BY count(DISTINCT v.id) DESC,t.name LIMIT 300;
$$;

CREATE OR REPLACE FUNCTION api_private.approve_tag_suggestions(p_suggestion_ids uuid[], p_reviewer_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  approved_count INTEGER := 0;
  suggestion RECORD;
  v_type text;
  v_blocked   INTEGER;
BEGIN
  IF NOT has_role_jwt('admin'::app_role) THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  -- A tag is not a taggable entity. Refuse loudly rather than writing a row that
  -- looks like an approval and is really a corrupted usage count.
  SELECT count(*) INTO v_blocked
  FROM public.tag_suggestions
  WHERE id = ANY(p_suggestion_ids)
    AND status = 'pending'
    AND entity_type = 'tag';

  IF v_blocked > 0 THEN
    RAISE EXCEPTION
      'cannot approve % tag-on-tag suggestion(s): approving assigns a tag to an entity, and these name a TAG as the entity. A near-duplicate warning is resolved by MERGING the two tags, or by rejecting it to dismiss the warning.',
      v_blocked
      USING ERRCODE = '22023';
  END IF;

  FOR suggestion IN
    SELECT id, entity_id, entity_type, tag_id, metadata
    FROM public.tag_suggestions
    WHERE id = ANY(p_suggestion_ids) AND status = 'pending' AND tag_id IS NOT NULL
  LOOP
    INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)
    VALUES (suggestion.tag_id, suggestion.entity_id, suggestion.entity_type)
    ON CONFLICT (tag_id, entity_id, entity_type) DO NOTHING;

    UPDATE public.tag_suggestions
    SET status = CASE WHEN p_reviewer_id IS NULL THEN 'auto_approved' ELSE 'approved' END,
        reviewed_by = p_reviewer_id,
        reviewed_at = now()
    WHERE id = suggestion.id;


    v_type:=CASE suggestion.entity_type WHEN 'events' THEN 'event' WHEN 'venues' THEN 'venue' WHEN 'organizations' THEN 'organization' ELSE suggestion.entity_type END;
    IF v_type IN ('event','venue','organization') THEN
      IF NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.id=suggestion.tag_id AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor')) THEN
        RAISE EXCEPTION 'assignment requires active canonical tag';
      END IF;
      UPDATE public.unified_tag_assignments SET assignment_source='manual',
        reviewed_at=now(),evidence=suggestion.metadata,
        assignment_context=suggestion.metadata->>'context'
      WHERE tag_id=suggestion.tag_id AND entity_id=suggestion.entity_id AND entity_type IN (v_type,v_type||'s');
      UPDATE public.tag_suggestions SET status='approved',reviewed_by=auth.uid(),reviewed_at=now()
        WHERE id=suggestion.id;
      IF v_type='event' THEN
        UPDATE public.events SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      ELSIF v_type='venue' THEN
        UPDATE public.venues SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      ELSE
        UPDATE public.organizations SET tags=coalesce(tags,'{}')||ARRAY[(SELECT slug FROM public.unified_tags WHERE id=suggestion.tag_id)]
          WHERE id=suggestion.entity_id;
      END IF;
    END IF;

    UPDATE public.unified_tags SET usage_count = (
      SELECT COUNT(*) FROM public.unified_tag_assignments WHERE tag_id = suggestion.tag_id
    ) WHERE id = suggestion.tag_id;

    approved_count := approved_count + 1;
  END LOOP;
  RETURN approved_count;
END;
$function$;

