-- Audience, practice, aesthetic and venue-feature tags are first-class canonical tags.
-- Place/person proxies and material attributes remain excluded.
-- Indexed canonical hits avoid scanning names and aliases for every stored slug.
CREATE OR REPLACE FUNCTION public.resolve_entity_tag(p_value text)
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE needle text:=lower(btrim(p_value)); found_id uuid; ids uuid[]; visited uuid[]:='{}'; item record; hop integer;
BEGIN
 IF needle IS NULL OR needle='' THEN RETURN NULL; END IF;
 SELECT t.id INTO found_id FROM public.unified_tags t WHERE t.slug=needle AND t.status='active'
   AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor','audience','practice','aesthetic','venue_feature');
 IF FOUND THEN RETURN found_id; END IF;
 SELECT t.merged_into_id INTO found_id FROM public.unified_tags t WHERE t.slug=needle AND t.status='merged';
 IF FOUND THEN
   FOR hop IN 1..10 LOOP
     EXIT WHEN found_id IS NULL OR found_id=ANY(visited);
     visited:=array_append(visited,found_id);
     SELECT t.id,t.status,t.merged_into_id,t.entity_kind::text kind INTO item FROM public.unified_tags t WHERE t.id=found_id;
     EXIT WHEN NOT FOUND;
     IF item.status='active' AND item.merged_into_id IS NULL AND item.kind IN ('concept','descriptor','audience','practice','aesthetic','venue_feature') THEN RETURN item.id; END IF;
     EXIT WHEN item.status<>'merged';
     found_id:=item.merged_into_id;
   END LOOP;
 END IF;
 SELECT array_agg(DISTINCT t.id) INTO ids FROM public.unified_tags t WHERE lower(t.name)=needle
   AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor','audience','practice','aesthetic','venue_feature');
 IF cardinality(ids)=1 THEN RETURN ids[1]; ELSIF cardinality(ids)>1 THEN RETURN NULL; END IF;
 SELECT array_agg(DISTINCT t.id) INTO ids FROM public.tag_aliases a JOIN public.unified_tags t ON t.id=a.canonical_tag_id
  WHERE a.review_status='approved' AND t.status='active' AND t.merged_into_id IS NULL
    AND t.entity_kind::text IN ('concept','descriptor','audience','practice','aesthetic','venue_feature')
    AND (lower(btrim(a.alias_name))=needle OR lower(btrim(a.alias_slug))=needle);
 IF cardinality(ids)=1 THEN RETURN ids[1]; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.entity_tag_facet(p_tag_id uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT coalesce(r.facet,CASE WHEN t.enrichment_status->>'directory_facet' IN ('kink','activity','audience','service','feature') THEN t.enrichment_status->>'directory_facet' END,CASE
   WHEN t.entity_kind::text='audience' THEN 'audience'
   WHEN t.entity_kind::text='venue_feature' THEN 'feature'
   WHEN t.category IN ('Fetishes','Practices & Play','Dynamics & Roles','Positions','Kink Community & Scenes','Sex & Kink') THEN 'kink'
   WHEN t.category IN ('Orientation','Gender','Audiences','Identity','Umbrella Terms & Labels') THEN 'audience'
   WHEN t.category IN ('Venue Features & Policies','Gear') THEN 'feature'
   ELSE 'activity' END)
 FROM public.unified_tags t LEFT JOIN public.entity_tag_rules r ON r.tag_id=t.id WHERE t.id=p_tag_id;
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
      IF NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.id=suggestion.tag_id AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor','audience','practice','aesthetic','venue_feature')) THEN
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

DO $verify$ BEGIN
 IF EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.slug IN ('youth','bipoc','seniors') AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text='audience' AND public.resolve_entity_tag(t.slug) IS DISTINCT FROM t.id) THEN
  RAISE EXCEPTION 'active audience tags remain unresolved';
 END IF;
END $verify$;


