-- One UPDATE per entity table shares trigger state and coalesces statement work.
CREATE OR REPLACE FUNCTION api_private.run_entity_tag_reconcile(p_batch integer DEFAULT 100,p_entity_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE processed integer:=0; changed integer:=0; part_processed integer; part_changed integer;
 prior_mode text:=coalesce(current_setting('app.entity_tag_mode',true),''); pattern text;
BEGIN
 PERFORM public.assert_admin_or_internal();
 IF p_entity_type IS NOT NULL AND p_entity_type NOT IN ('event','venue','organization') THEN RAISE EXCEPTION 'invalid entity type'; END IF;
 PERFORM set_config('app.entity_tag_mode','legacy',true);
 SELECT string_agg('('||r.pattern||')','|') INTO pattern FROM public.entity_tag_rules r;
 CREATE TEMP TABLE IF NOT EXISTS pg_temp.entity_tag_batch(kind text,id uuid,tags text[]) ON COMMIT DROP;
 TRUNCATE pg_temp.entity_tag_batch;
 INSERT INTO pg_temp.entity_tag_batch(kind,id,tags)
SELECT * FROM (
     SELECT 'event' type,e.id,e.tags FROM public.events e WHERE (p_entity_type IS NULL OR p_entity_type='event')
       AND e.duplicate_of_id IS NULL AND e.status='active' AND e.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(e.tags)>0 OR coalesce(e.title,'')||' '||coalesce(e.description,'') ~* pattern)
     UNION ALL
     SELECT 'venue',v.id,v.tags FROM public.venues v WHERE (p_entity_type IS NULL OR p_entity_type='venue')
       AND v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
       AND v.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(v.tags)>0 OR coalesce(v.name,'')||' '||coalesce(v.description,'') ~* pattern)
     UNION ALL
     SELECT 'organization',o.id,o.tags FROM public.organizations o WHERE (p_entity_type IS NULL OR p_entity_type='organization')
       AND o.duplicate_of_id IS NULL AND o.status='active' AND o.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(o.tags)>0 OR coalesce(o.name,'')||' '||coalesce(o.description,'') ~* pattern)
   ) x ORDER BY type,id LIMIT greatest(0,least(coalesce(p_batch,100),500));
 ANALYZE pg_temp.entity_tag_batch;
 IF EXISTS(SELECT 1 FROM pg_temp.entity_tag_batch WHERE kind='event') THEN
   WITH updated AS (
     UPDATE public.events e SET tags=e.tags FROM pg_temp.entity_tag_batch b
      WHERE b.kind='event' AND e.id=b.id RETURNING b.tags old_tags,e.tags new_tags
   )
   SELECT count(*)::integer,(count(*) FILTER(WHERE old_tags IS DISTINCT FROM new_tags))::integer
     INTO part_processed,part_changed FROM updated;
   processed:=processed+part_processed; changed:=changed+part_changed;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.entity_tag_batch WHERE kind='venue') THEN
   WITH updated AS (
     UPDATE public.venues e SET tags=e.tags FROM pg_temp.entity_tag_batch b
      WHERE b.kind='venue' AND e.id=b.id RETURNING b.tags old_tags,e.tags new_tags
   )
   SELECT count(*)::integer,(count(*) FILTER(WHERE old_tags IS DISTINCT FROM new_tags))::integer
     INTO part_processed,part_changed FROM updated;
   processed:=processed+part_processed; changed:=changed+part_changed;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.entity_tag_batch WHERE kind='organization') THEN
   WITH updated AS (
     UPDATE public.organizations e SET tags=e.tags FROM pg_temp.entity_tag_batch b
      WHERE b.kind='organization' AND e.id=b.id RETURNING b.tags old_tags,e.tags new_tags
   )
   SELECT count(*)::integer,(count(*) FILTER(WHERE old_tags IS DISTINCT FROM new_tags))::integer
     INTO part_processed,part_changed FROM updated;
   processed:=processed+part_processed; changed:=changed+part_changed;
 END IF;
 PERFORM set_config('app.entity_tag_mode',prior_mode,true);
 RETURN jsonb_build_object('processed',processed,'changed',changed);
END $$;

