SET LOCAL lock_timeout='2s';
CREATE INDEX IF NOT EXISTS entity_tag_pending_events ON public.events(id)
 WHERE duplicate_of_id IS NULL AND status='active' AND enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1';
CREATE INDEX IF NOT EXISTS entity_tag_pending_venues ON public.venues(id)
 WHERE duplicate_of_id IS NULL AND closed_at IS NULL AND review_status IS DISTINCT FROM 'archived'
 AND enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1';
CREATE INDEX IF NOT EXISTS entity_tag_pending_organizations ON public.organizations(id)
 WHERE duplicate_of_id IS NULL AND status='active' AND enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1';
-- Bound selection before sorting; avoid rescanning every directory for each batch.
CREATE OR REPLACE FUNCTION api_private.run_entity_tag_reconcile(p_batch integer DEFAULT 100,p_entity_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE processed integer:=0; changed integer:=0; part_processed integer; part_changed integer;
 entity_kind text; selected_rows integer;
 prior_mode text:=coalesce(current_setting('app.entity_tag_mode',true),''); pattern text;
BEGIN
 PERFORM public.assert_admin_or_internal();
 IF p_entity_type IS NOT NULL AND p_entity_type NOT IN ('event','venue','organization') THEN RAISE EXCEPTION 'invalid entity type'; END IF;
 PERFORM set_config('app.entity_tag_mode','legacy',true);
 SELECT string_agg('('||r.pattern||')','|') INTO pattern FROM public.entity_tag_rules r;
 CREATE TEMP TABLE IF NOT EXISTS pg_temp.entity_tag_batch(kind text,id uuid,tags text[]) ON COMMIT DROP;
 TRUNCATE pg_temp.entity_tag_batch;
 FOR entity_kind IN SELECT unnest(CASE WHEN p_entity_type IS NULL THEN ARRAY['event','organization','venue'] ELSE ARRAY[p_entity_type] END) LOOP
   IF entity_kind='event' THEN
     INSERT INTO pg_temp.entity_tag_batch(kind,id,tags)
     SELECT 'event',e.id,e.tags FROM public.events e
       WHERE e.duplicate_of_id IS NULL AND e.status='active'
       AND e.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(e.tags)>0 OR coalesce(e.title,'')||' '||coalesce(e.description,'') ~* pattern)
       ORDER BY e.id LIMIT greatest(0,least(coalesce(p_batch,100),500));
   ELSIF entity_kind='venue' THEN
     INSERT INTO pg_temp.entity_tag_batch(kind,id,tags)
     SELECT 'venue',v.id,v.tags FROM public.venues v
       WHERE v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
       AND v.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(v.tags)>0 OR coalesce(v.name,'')||' '||coalesce(v.description,'') ~* pattern)
       ORDER BY v.id LIMIT greatest(0,least(coalesce(p_batch,100),500));
   ELSE
     INSERT INTO pg_temp.entity_tag_batch(kind,id,tags)
     SELECT 'organization',o.id,o.tags FROM public.organizations o
       WHERE o.duplicate_of_id IS NULL AND o.status='active'
       AND o.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(o.tags)>0 OR coalesce(o.name,'')||' '||coalesce(o.description,'') ~* pattern)
       ORDER BY o.id LIMIT greatest(0,least(coalesce(p_batch,100),500));
   END IF;
   GET DIAGNOSTICS selected_rows=ROW_COUNT;
   EXIT WHEN selected_rows>0;
 END LOOP;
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

-- Rotate directories; every transaction stays below the worker timeout.
SELECT cron.schedule('entity_tag_reconcile','* * * * *',
 $job$SELECT public.run_entity_tag_reconcile(100,(ARRAY['event','venue','organization'])[1+(extract(epoch FROM now())::bigint/60%3)::integer]);$job$);

