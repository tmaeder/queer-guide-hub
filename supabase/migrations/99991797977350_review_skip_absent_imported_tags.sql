CREATE OR REPLACE FUNCTION api_private.entity_tag_review_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_tags text[]; v_tagging jsonb; v_slug text; v_type text:=rtrim(NEW.entity_type,'s');
 v_mode text:=coalesce(current_setting('app.entity_tag_mode',true),'');
 v_reject text:=coalesce(current_setting('app.entity_tag_reject',true),'');
BEGIN
 IF pg_trigger_depth()>1 OR NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status<>'rejected'
   OR NEW.tag_id IS NULL OR v_type NOT IN ('event','venue','organization') THEN RETURN NULL; END IF;
 SELECT slug INTO v_slug FROM public.unified_tags WHERE id=NEW.tag_id;

 -- Mixed approvals reject each unchecked suggestion. For an unattached
 -- import, the rejection itself is sufficient. Rules still need the normal
 -- write to refresh evidence, as do tags with any assignment to clean up.
 IF OLD.status='pending' AND NEW.reviewed_by=auth.uid()
    AND NEW.metadata->>'origin'='imported-tag' AND v_slug IS NOT NULL
    AND v_type IN ('venue','organization')
    AND NOT EXISTS (SELECT FROM public.entity_tag_rules WHERE tag_id=NEW.tag_id) THEN
   IF v_type='venue' THEN
     SELECT tags,enrichment_status->'tagging_v1' INTO v_tags,v_tagging
       FROM public.venues WHERE id=NEW.entity_id FOR UPDATE;
   ELSE
     SELECT tags,enrichment_status->'tagging_v1' INTO v_tags,v_tagging
       FROM public.organizations WHERE id=NEW.entity_id FOR UPDATE;
   END IF;
   IF FOUND AND v_tagging ? 'previous_tags'
      AND NOT (v_slug=ANY(coalesce(v_tags,'{}')))
      AND NOT coalesce((v_tagging->'evidence') ? v_slug,false)
      AND NOT coalesce((v_tagging->'manual_added') ? v_slug,false)
      AND NOT EXISTS (SELECT FROM public.unified_tag_assignments
        WHERE entity_id=NEW.entity_id AND tag_id=NEW.tag_id AND entity_type IN (v_type,v_type||'s'))
      AND (v_type<>'venue' OR NOT EXISTS (SELECT FROM public.venue_tag_assignments
        WHERE venue_id=NEW.entity_id AND tag_id=NEW.tag_id)) THEN
     RETURN NULL;
   END IF;
 END IF;

 PERFORM set_config('app.entity_tag_mode','review',true);
 PERFORM set_config('app.entity_tag_reject',NEW.tag_id::text,true);
 IF v_type='event' THEN UPDATE public.events SET tags=array_remove(tags,v_slug) WHERE id=NEW.entity_id;
 ELSIF v_type='venue' THEN UPDATE public.venues SET tags=array_remove(tags,v_slug) WHERE id=NEW.entity_id;
 ELSE UPDATE public.organizations SET tags=array_remove(tags,v_slug) WHERE id=NEW.entity_id; END IF;
 PERFORM set_config('app.entity_tag_mode',v_mode,true);
 PERFORM set_config('app.entity_tag_reject',v_reject,true);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION api_private.entity_tag_review_changed() FROM PUBLIC,anon,authenticated;
