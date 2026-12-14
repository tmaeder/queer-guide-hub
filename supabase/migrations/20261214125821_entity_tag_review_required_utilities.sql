-- Utility vocabulary does not validate an imported service or activity claim.
UPDATE public.unified_tags SET enrichment_status=jsonb_set(coalesce(enrichment_status,'{}'),'{directory_review}',coalesce(enrichment_status->'directory_review','{}')||'{"require_assignment_review":true}'::jsonb)
WHERE slug IN('hepatitis-testing','no-referral-needed','walk-in','rapid-test','prevention-referral','interpreter-available','free-testing','appointment-required','self-test','tuberculosis-services','abortion-care','bowling','pickleball','volleyball','softball','kickball','dodgeball','flag-football');

CREATE OR REPLACE FUNCTION api_private.entity_tags_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_row jsonb:=to_jsonb(NEW); v_old jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE '{}' END;
 v_type text:=CASE TG_TABLE_NAME WHEN 'events' THEN 'event' WHEN 'venues' THEN 'venue' ELSE 'organization' END;
 v_title text:=coalesce(v_row->>'title',v_row->>'name','');
 v_url text:=v_row->>'website'; v_raw text[]:=coalesce(NEW.tags,'{}'); v_out text[]:='{}';
 v_evidence jsonb:='{}'; v_id uuid; v_tag text; v_slug text; v_requires_review boolean; c record;
 v_manual boolean:=coalesce(public.has_role_jwt('admin'::public.app_role),false) AND auth.uid() IS NOT NULL;
 v_legacy boolean:=current_setting('app.entity_tag_mode',true)='legacy';
 v_rejected boolean; v_meta jsonb; v_backup jsonb; v_manual_slugs text[]:='{}';
BEGIN
 IF current_setting('app.entity_tag_sync',true)='on' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND coalesce(current_setting('app.entity_tag_mode',true),'') NOT IN ('legacy','source','review') AND NEW.tags IS NOT DISTINCT FROM OLD.tags
    AND v_row->>'description' IS NOT DISTINCT FROM v_old->>'description'
    AND v_title IS NOT DISTINCT FROM coalesce(v_old->>'title',v_old->>'name','')
    AND v_url IS NOT DISTINCT FROM v_old->>'website'
    AND v_row->'amenities' IS NOT DISTINCT FROM v_old->'amenities'
    AND v_row->'target_groups' IS NOT DISTINCT FROM v_old->'target_groups'
    AND v_row->'services' IS NOT DISTINCT FROM v_old->'services' THEN RETURN NEW; END IF;
 IF v_url IS NULL OR v_url !~ '^https?://' THEN
   IF v_type='event' THEN SELECT s.source_url INTO v_url FROM public.event_sources s WHERE s.event_id=NEW.id AND s.source_url ~ '^https?://' ORDER BY s.is_primary DESC,s.last_seen_at DESC LIMIT 1;
   ELSIF v_type='venue' THEN SELECT s.source_url INTO v_url FROM public.venue_sources s WHERE s.venue_id=NEW.id AND s.source_url ~ '^https?://' ORDER BY s.is_primary DESC,s.last_seen_at DESC LIMIT 1;
   END IF;
 END IF;

 -- Structured features/audiences/services are evidence on the entity itself.
 FOR c IN
   SELECT DISTINCT t.id tag_id,t.slug,x.field,x.label FROM (
     SELECT a.field,jsonb_array_elements_text(v_row->a.field) label
     FROM (VALUES('target_groups'),('services'),('amenities')) a(field)
     WHERE jsonb_typeof(v_row->a.field)='array'
   ) x JOIN public.unified_tags t ON t.id=public.resolve_entity_tag(x.label)
   WHERE x.field<>'amenities' OR EXISTS(SELECT 1 FROM public.kink_filter_terms k WHERE k.tag_id=t.id AND k.enabled AND k.amenity_slug=x.label)
 LOOP
   IF NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=c.tag_id AND q.status='rejected') THEN
     v_out:=array_append(v_out,c.slug);
     v_evidence:=v_evidence||jsonb_build_object(c.slug,jsonb_build_object('source_url',v_url,'excerpt',c.field||': '||c.label,
       'context',CASE c.field WHEN 'target_groups' THEN 'audience' WHEN 'services' THEN 'service' ELSE 'feature' END,
       'facet',CASE c.field WHEN 'target_groups' THEN 'audience' WHEN 'services' THEN 'service' ELSE 'feature' END,
       'origin','structured-field','fingerprint',md5(c.field||'|'||c.label)));
   END IF;
 END LOOP;

 FOR c IN SELECT * FROM public.entity_tag_candidates(v_type,v_title,v_row->>'description',v_url) LOOP
   v_meta:=jsonb_build_object('fingerprint',c.fingerprint,'source_url',c.source_url,'excerpt',c.excerpt,'facet',c.facet,'context',c.context,'origin','catalogue-source-copy');
   IF current_setting('app.entity_tag_reject',true)=c.tag_id::text THEN
     UPDATE public.tag_suggestions SET metadata=coalesce(metadata,'{}')||v_meta
       WHERE entity_id=NEW.id AND entity_type IN (v_type,TG_TABLE_NAME) AND tag_id=c.tag_id AND status='rejected';
     CONTINUE;
   END IF;
   SELECT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id
     AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=c.tag_id AND q.status='rejected'
     AND (q.metadata->>'fingerprint' IS NULL OR q.metadata->>'fingerprint'=c.fingerprint)) INTO v_rejected;
   IF c.auto_apply AND NOT v_rejected THEN
     v_out:=array_append(v_out,c.slug); v_evidence:=v_evidence||jsonb_build_object(c.slug,v_meta);
     UPDATE public.tag_suggestions SET status='auto_approved',metadata=v_meta,reviewed_at=now()
       WHERE entity_id=NEW.id AND entity_type=v_type AND tag_id=c.tag_id
       AND source='entity-tag-rules-v1' AND status='pending';
   ELSIF NOT v_rejected THEN PERFORM api_private.queue_entity_tag(v_type,NEW.id,c.tag_id,c.slug,v_meta);
   END IF;
 END LOOP;

 -- Explicit human removals are remembered so an importer cannot add them back.
 IF TG_OP='UPDATE' AND v_manual AND NEW.tags IS DISTINCT FROM OLD.tags THEN
   FOR v_tag IN SELECT unnest(coalesce(OLD.tags,'{}')) EXCEPT SELECT unnest(v_raw) LOOP
     v_id:=public.resolve_entity_tag(v_tag);
     IF v_id=ANY(ARRAY(SELECT public.resolve_entity_tag(s) FROM unnest(v_raw) s)) THEN CONTINUE; END IF;
     IF v_id IS NOT NULL THEN
       SELECT slug INTO v_slug FROM public.unified_tags WHERE id=v_id;
       INSERT INTO public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,reviewed_by,reviewed_at,metadata)
       VALUES(v_type,NEW.id,v_id,v_slug,'entity-tag-rules-v1','rejected',1,'Removed by editor',auth.uid(),now(),v_evidence->v_slug)
       ON CONFLICT(entity_id,entity_type,suggested_tag_name) DO UPDATE SET status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),metadata=coalesce(excluded.metadata,tag_suggestions.metadata);
       v_out:=array_remove(v_out,v_slug); v_evidence:=v_evidence-v_slug;
     END IF;
   END LOOP;
 END IF;

 FOREACH v_tag IN ARRAY v_raw LOOP
   IF nullif(btrim(v_tag),'') IS NULL THEN CONTINUE; END IF;
   v_id:=public.resolve_entity_tag(v_tag);
   SELECT slug,coalesce(enrichment_status#>>'{directory_review,require_assignment_review}','false')='true'
     INTO v_slug,v_requires_review FROM public.unified_tags WHERE id=v_id;
   IF NOT v_manual AND v_requires_review
     AND NOT EXISTS(SELECT 1 FROM public.unified_tag_assignments a WHERE a.entity_id=NEW.id AND a.tag_id=v_id
       AND a.entity_type IN (v_type,TG_TABLE_NAME) AND a.reviewed_at IS NOT NULL) THEN
     PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,v_slug,
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag',
         'fingerprint',md5(coalesce(v_url,'')||'|'||v_tag),
         'review_requirement','explicit-provider-or-programme-evidence'));
     CONTINUE;
   END IF;
   IF NOT v_manual AND v_id IS NOT NULL AND NOT v_slug=ANY(v_out)
     AND NOT EXISTS(SELECT 1 FROM public.unified_tag_assignments a WHERE a.entity_id=NEW.id AND a.tag_id=v_id AND a.reviewed_at IS NOT NULL)
     AND EXISTS(SELECT 1 FROM public.entity_tag_rules r WHERE r.tag_id=v_id
       AND (v_title||' '||coalesce(v_row->>'description','')) ~*
         ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^.!?,;:]{0,35}'||r.pattern)) THEN
     PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,v_slug,jsonb_build_object('source_url',v_url,'excerpt',left(v_title||' '||coalesce(v_row->>'description',''),1000),'origin','contradictory-source'));
     CONTINUE;
   END IF;
   IF v_id IS NOT NULL AND (v_manual OR v_legacy OR v_slug=ANY(v_out)
     OR (TG_OP='UPDATE' AND v_tag=ANY(coalesce(OLD.tags,'{}')) AND NOT EXISTS(
       SELECT 1 FROM public.unified_tag_assignments a WHERE a.entity_id=NEW.id AND a.tag_id=v_id
       AND a.entity_type IN (v_type,TG_TABLE_NAME) AND a.assignment_source='source-rule-v1' AND a.reviewed_at IS NULL))) THEN
     IF NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id
       AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=v_id AND q.status='rejected') OR v_manual THEN
       v_out:=array_append(v_out,v_slug);
       IF v_manual AND (TG_OP='INSERT' OR NOT v_slug=ANY(coalesce(OLD.tags,'{}'))) THEN v_manual_slugs:=array_append(v_manual_slugs,v_slug); END IF;
       IF v_manual THEN
         UPDATE public.tag_suggestions SET status='approved',reviewed_by=auth.uid(),reviewed_at=now()
          WHERE entity_id=NEW.id AND entity_type IN (v_type,TG_TABLE_NAME) AND tag_id=v_id AND status='rejected';
       END IF;
     END IF;
   ELSIF v_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id
     AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=v_id AND q.status='rejected') THEN
     PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,coalesce(v_slug,btrim(v_tag)),
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag','fingerprint',md5(coalesce(v_url,'')||'|'||v_tag)));
   END IF;
 END LOOP;

 -- Reviewed choices survive automated writers even when the incoming array omits them.
 IF NOT v_manual THEN
   SELECT v_out||coalesce(array_agg(t.slug),'{}') INTO v_out FROM public.unified_tag_assignments a
    JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active' AND t.merged_into_id IS NULL
    WHERE a.entity_id=NEW.id AND a.entity_type IN (v_type,TG_TABLE_NAME) AND a.reviewed_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=a.tag_id AND q.status='rejected');
 END IF;
 SELECT coalesce(array_agg(DISTINCT s ORDER BY s),'{}') INTO NEW.tags FROM unnest(v_out) s;
 v_backup:=coalesce(NEW.enrichment_status->'tagging_v1','{}');
 IF NOT v_backup ? 'previous_tags' THEN
   v_backup:=v_backup||jsonb_build_object('previous_tags',CASE WHEN TG_OP='UPDATE' THEN OLD.tags ELSE v_raw END,'raw_input',v_raw,'previous_assignments',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM public.unified_tag_assignments a WHERE a.entity_id=NEW.id AND a.entity_type IN (v_type,TG_TABLE_NAME)),'[]'));
 END IF;
 NEW.enrichment_status:=coalesce(NEW.enrichment_status,'{}')||jsonb_build_object('tagging_v1',v_backup||jsonb_build_object('version',1,'processed_at',now(),'evidence',v_evidence,'manual_added',v_manual_slugs));
 RETURN NEW;
END $function$
;
