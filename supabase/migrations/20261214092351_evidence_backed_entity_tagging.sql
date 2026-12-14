-- Canonical IDs, local evidence and one projection contract for directory tags.
SET LOCAL lock_timeout='2s';
DO $$
DECLARE attempt integer;
BEGIN
 FOR attempt IN 1..24 LOOP
   BEGIN
     LOCK TABLE public.events,public.venues,public.organizations,public.unified_tag_assignments,
       public.venue_tag_assignments,public.unified_tags,public.tag_aliases,public.tag_suggestions,
       public.kink_filter_terms,public.event_sources,public.venue_sources
       IN SHARE ROW EXCLUSIVE MODE NOWAIT;
     RETURN;
   EXCEPTION WHEN lock_not_available THEN
     IF attempt=24 THEN RAISE; END IF;
     PERFORM pg_sleep(0.5);
   END;
 END LOOP;
END $$;
CREATE TABLE public.entity_tag_rules (
  tag_id uuid NOT NULL REFERENCES public.unified_tags(id) ON DELETE CASCADE,
  facet text NOT NULL CHECK (facet IN ('kink','activity','audience','service','feature')),
  pattern text NOT NULL,
  context_pattern text,
  PRIMARY KEY (tag_id)
);
ALTER TABLE public.entity_tag_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY entity_tag_rules_read ON public.entity_tag_rules FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.entity_tag_rules TO anon, authenticated;
GRANT ALL ON public.entity_tag_rules TO service_role;

ALTER TABLE public.unified_tag_assignments
  ADD COLUMN assignment_source text NOT NULL DEFAULT 'legacy',
  ADD COLUMN assignment_context text,
  ADD COLUMN evidence jsonb,
  ADD COLUMN reviewed_at timestamptz;

CREATE OR REPLACE FUNCTION public.entity_tag_entity_visible(p_type text,p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE
 WHEN p_type IN ('event','events') THEN EXISTS(SELECT 1 FROM public.events e WHERE e.id=p_id
   AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review')
   AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
 WHEN p_type IN ('venue','venues') THEN EXISTS(SELECT 1 FROM public.venues v WHERE v.id=p_id
   AND v.duplicate_of_id IS NULL AND v.review_status IS DISTINCT FROM 'archived'
   AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL))
 WHEN p_type IN ('organization','organizations') THEN EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_id
   AND o.status='active' AND o.duplicate_of_id IS NULL AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
 ELSE true END;
$$;
ALTER TABLE public.unified_tag_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tag_suggestions ENABLE ROW LEVEL SECURITY;
CREATE POLICY entity_tags_directory_visibility ON public.unified_tag_assignments AS RESTRICTIVE FOR SELECT TO anon,authenticated
 USING(public.has_role_jwt('admin') OR public.has_role_jwt('moderator') OR public.entity_tag_entity_visible(entity_type,entity_id));
CREATE POLICY entity_tag_suggestions_directory_visibility ON public.tag_suggestions AS RESTRICTIVE FOR SELECT TO anon,authenticated
 USING(public.has_role_jwt('admin') OR public.has_role_jwt('moderator') OR public.entity_tag_entity_visible(entity_type,entity_id));

CREATE OR REPLACE FUNCTION api_private.entity_tag_assignment_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_type text:=CASE WHEN TG_OP='DELETE' THEN OLD.entity_type ELSE NEW.entity_type END;
BEGIN
 IF v_type IN ('event','events','venue','venues','organization','organizations')
   OR (TG_OP='UPDATE' AND OLD.entity_type IN ('event','events','venue','venues','organization','organizations')) THEN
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
REVOKE ALL ON FUNCTION api_private.entity_tag_assignment_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER entity_tag_assignment_guard BEFORE INSERT OR UPDATE OR DELETE ON public.unified_tag_assignments
 FOR EACH ROW EXECUTE FUNCTION api_private.entity_tag_assignment_guard();

INSERT INTO public.entity_tag_rules(tag_id,facet,pattern,context_pattern)
SELECT t.id,r.facet,r.pattern,r.context_pattern
FROM (VALUES
 ('bdsm','kink','\mbdsm\M',NULL),
 ('bondage','kink','\mbondage\M',NULL),
 ('shibari','kink','\mshibari\M',NULL),
 ('kinbaku','kink','\mkinbaku\M',NULL),
 ('fisting','kink','\m(fisting|fistfuck\w*|fist[- ]?fucking)\M',NULL),
 ('piss-play','kink','\m(piss[- ]?play|piss(ing)?|golden showers?|water[- ]?sports?)\M','\m(fetish|kink\w*|sex\w*|play|piss(ing)? (party|night|area|show)|golden showers?)\M'),
 ('puppy-play','kink','\m(puppy play|pup play|pet play|pup[- ]and[- ]pet play)\M',NULL),
 ('spanking','kink','\mspanking\M',NULL),
 ('cock-and-ball-torture','kink','\mcock[- ]and[- ]ball torture\M',NULL),
 ('leather','kink','\mleather\M','\m(fetish\w*|kink\w*|bdsm|leathermen|leather (bar|club|community|scene|pride|social|weekend|night|contest)|mr[.]? leather)\M'),
 ('rubber','kink','\mrubber\M','\m(fetish\w*|kink\w*|bdsm|rubber (club|community|scene|pride|social|weekend|night|men|gear|wear))\M'),
 ('latex','kink','\mlatex\M','\m(fetish\w*|kink\w*|bdsm|latex (club|community|scene|party|night|gear|wear))\M'),
 ('sneakers','kink','\msneakers?\M','\m(fetish\w*|kink\w*|sneaker (party|night|social))\M'),
 ('drag','activity','\m(drag (show\w*|performance\w*|bingo|brunch|queen\w*|king\w*|cabaret)|drag[- ]show\w*)\M',NULL),
 ('karaoke','activity','\mkaraoke\M',NULL),
 ('live-music-venue','activity','\mlive music\M',NULL),
 ('techno','activity','\mtechno\M',NULL),
 ('house-music','activity','\mhouse music\M',NULL),
 ('film','activity','\m(film screenings?|film festivals?|cinema screenings?)\M',NULL),
 ('comedy','activity','\m(stand[- ]up comedy|comedy (show\w*|night\w*|club\w*))\M',NULL),
 ('yoga','activity','\myoga (class\w*|session\w*|workshop\w*)\M',NULL),
 ('counseling','service','\m(counselling|counseling)\M','\m(offer\w*|provid\w*|service\w*|support\w*|free|confidential)\M'),
 ('legal-aid','service','\mlegal (advice|aid|assistance|support)\M','\m(offer\w*|provid\w*|service\w*|free|confidential)\M'),
 ('news-education','service','\m(educational (program\w*|workshop\w*)|provides? education)\M',NULL),
 ('advocacy','service','\m(advocacy|advocates? for)\M',NULL),
 ('darkroom','feature','\mdark[- ]?rooms?\M',NULL),
 ('glory-hole','feature','\mglory[- ]?holes?\M',NULL),
 ('sex-swing','feature','\m(sex swings?|slings?)\M','\m(bdsm|fetish\w*|kink\w*|sex\w*|play\w*|dungeon\w*|cruis\w*)\M')
) r(slug,facet,pattern,context_pattern)
JOIN public.unified_tags t ON t.slug=r.slug AND t.status='active' AND t.merged_into_id IS NULL;

-- Reviewed slang labels; never auto-approve an imported alias or shadow a term.
INSERT INTO public.tag_aliases(canonical_tag_id,alias_name,alias_slug,alias_type,review_status)
SELECT t.id,a.name,a.slug,'synonym','approved'
FROM (VALUES('piss-play','Piss','piss'),('piss-play','Pissing','pissing'),('puppy-play','Pup Play','pup-play')) a(canonical,name,slug)
JOIN public.unified_tags t ON t.slug=a.canonical AND t.status='active'
WHERE NOT EXISTS(SELECT 1 FROM public.tag_aliases x WHERE x.alias_slug=a.slug OR lower(x.alias_name)=lower(a.name))
  AND NOT EXISTS(SELECT 1 FROM public.unified_tags x WHERE x.slug=a.slug AND x.status='active');

CREATE OR REPLACE FUNCTION public.resolve_entity_tag(p_value text)
RETURNS uuid LANGUAGE sql STABLE SET search_path TO '' AS $$
  WITH RECURSIVE merged AS (
    SELECT old.id,old.merged_into_id target,ARRAY[old.id] path FROM public.unified_tags old
     WHERE old.status='merged' AND old.slug=lower(btrim(p_value))
    UNION ALL
    SELECT t.id,t.merged_into_id,m.path||t.id FROM merged m JOIN public.unified_tags t ON t.id=m.target
     WHERE t.status='merged' AND cardinality(m.path)<10 AND NOT t.id=ANY(m.path)
  ), choices AS (
    SELECT t.id,0 priority FROM public.unified_tags t
     WHERE t.slug=lower(btrim(p_value)) AND t.status='active' AND t.merged_into_id IS NULL
       AND t.entity_kind::text IN ('concept','descriptor')
    UNION ALL
    SELECT t.id,0 FROM merged m JOIN public.unified_tags t ON t.id=m.target
     WHERE t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor')
    UNION ALL
    SELECT t.id,1 FROM public.unified_tags t
     WHERE lower(t.name)=lower(btrim(p_value)) AND t.status='active' AND t.merged_into_id IS NULL
       AND t.entity_kind::text IN ('concept','descriptor')
    UNION ALL
    SELECT t.id,2 FROM public.tag_aliases a JOIN public.unified_tags t ON t.id=a.canonical_tag_id
     WHERE a.review_status='approved' AND t.status='active' AND t.merged_into_id IS NULL
       AND t.entity_kind::text IN ('concept','descriptor')
       AND lower(btrim(p_value)) IN (lower(btrim(a.alias_name)),lower(btrim(a.alias_slug)))
  ), best AS (SELECT DISTINCT id FROM choices WHERE priority=(SELECT min(priority) FROM choices))
  SELECT CASE WHEN count(*)=1 THEN (array_agg(id))[1] END FROM best;
$$;

CREATE OR REPLACE FUNCTION public.entity_tag_facet(p_tag_id uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT coalesce(r.facet,CASE
   WHEN t.category IN ('Fetishes','Practices & Play','Dynamics & Roles','Positions','Kink Community & Scenes','Sex & Kink') THEN 'kink'
   WHEN t.category IN ('Orientation','Gender','Audiences','Identity','Umbrella Terms & Labels') THEN 'audience'
   WHEN t.category IN ('Venue Features & Policies','Gear') THEN 'feature'
   ELSE 'activity' END)
 FROM public.unified_tags t LEFT JOIN public.entity_tag_rules r ON r.tag_id=t.id WHERE t.id=p_tag_id;
$$;

CREATE OR REPLACE FUNCTION public.entity_tag_candidates(p_type text,p_title text,p_description text,p_url text)
RETURNS TABLE(tag_id uuid,slug text,facet text,context text,excerpt text,source_url text,auto_apply boolean,fingerprint text)
LANGUAGE sql STABLE SET search_path TO '' AS $$
 WITH sentences AS (
   SELECT btrim(s) sentence,origin FROM (
     SELECT split_part(coalesce(p_title,''),'@',1) s,'title' origin
     UNION ALL SELECT regexp_split_to_table(regexp_replace(coalesce(p_description,''),'<[^>]+>',' ','g'),'[.!?\n]+'),'description'
   ) x WHERE length(btrim(s))>0
 ), hits AS (
   SELECT r.tag_id,t.slug,r.facet,s.sentence,s.origin,
     CASE WHEN p_type='organization' AND r.facet='kink' THEN 'community-focus'
          WHEN r.facet='kink' AND s.sentence ~* '\mdress[- ]?code\M' THEN 'dress-code'
          WHEN p_type='venue' AND r.facet='kink' AND s.sentence ~* '\m(dungeon|equipment|rooms?)\M' THEN 'facility'
          WHEN r.facet='kink' AND s.sentence ~* '\m(play|dungeon|equipment)\M' THEN 'play'
          WHEN r.facet='kink' THEN 'theme' ELSE r.facet END ctx,
     (r.context_pattern IS NULL OR s.sentence ~* r.context_pattern)
       AND coalesce(p_url,'') ~ '^https?://'
       AND s.sentence !~* '\m(held at|takes place at|hosted by|next to|nearby|opposite|formerly|used to|once hosted)\M'
       AND (p_type<>'venue' OR s.origin='title' OR
         s.sentence !~* '\m(this (saturday|sunday|friday)|on (saturday|sunday|friday))\M')
       AND (p_type<>'venue' OR s.origin='title' OR
         s.sentence !~* '\m(party|event|festival|tonight)\M' OR
         s.sentence ~* '\m(regular\w*|weekly|every|dedicated|facilities|dungeon|equipped)\M') supported
   FROM public.entity_tag_rules r JOIN public.unified_tags t ON t.id=r.tag_id AND t.status='active' AND t.merged_into_id IS NULL
   JOIN sentences s ON s.sentence ~* r.pattern
   WHERE NOT s.sentence ~* ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^,;:]{0,35}'||r.pattern)
     AND NOT s.sentence ~* (r.pattern||'[^,;:]{0,20}\m(prohibited|banned|forbidden|not allowed|unavailable|verboten)\M')
     AND NOT (r.facet='service' AND p_type='event' AND s.sentence ~* '\m(fundraiser|fundraising|benefit|raising money)\M')
 ), best AS (
   SELECT DISTINCT ON (tag_id) * FROM hits ORDER BY tag_id,supported DESC,(origin='title') DESC,length(sentence)
 )
 SELECT tag_id,slug,facet,ctx,left(sentence,1000),p_url,supported,
        md5(tag_id::text||'|'||ctx||'|'||sentence||'|'||coalesce(p_url,'')) FROM best;
$$;

CREATE OR REPLACE FUNCTION api_private.queue_entity_tag(p_type text,p_id uuid,p_tag_id uuid,p_label text,p_metadata jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 INSERT INTO public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,metadata)
 VALUES(p_type,p_id,p_tag_id,p_label,'entity-tag-rules-v1','pending',0.7,'Source evidence requires review',p_metadata)
 ON CONFLICT (entity_id,entity_type,suggested_tag_name) DO UPDATE
 SET tag_id=excluded.tag_id,metadata=excluded.metadata,reason=excluded.reason,status='pending',reviewed_at=NULL
 WHERE tag_suggestions.status='pending' OR
   (tag_suggestions.status='rejected' AND tag_suggestions.metadata->>'fingerprint' IS NOT NULL
    AND tag_suggestions.metadata->>'fingerprint' IS DISTINCT FROM excluded.metadata->>'fingerprint');
END $$;
REVOKE ALL ON FUNCTION api_private.queue_entity_tag(text,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION api_private.entity_tags_before_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
 v_row jsonb:=to_jsonb(NEW); v_old jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE '{}' END;
 v_type text:=CASE TG_TABLE_NAME WHEN 'events' THEN 'event' WHEN 'venues' THEN 'venue' ELSE 'organization' END;
 v_title text:=coalesce(v_row->>'title',v_row->>'name','');
 v_url text:=v_row->>'website'; v_raw text[]:=coalesce(NEW.tags,'{}'); v_out text[]:='{}';
 v_evidence jsonb:='{}'; v_id uuid; v_tag text; v_slug text; c record;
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
   SELECT slug INTO v_slug FROM public.unified_tags WHERE id=v_id;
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
END $$;
REVOKE ALL ON FUNCTION api_private.entity_tags_before_write() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION api_private.entity_tags_after_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_type text:=CASE TG_TABLE_NAME WHEN 'events' THEN 'event' WHEN 'venues' THEN 'venue' ELSE 'organization' END;
 v_prior text:=coalesce(current_setting('app.entity_tag_sync',true),'');
BEGIN
 IF v_prior='on' THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND NEW.tags IS NOT DISTINCT FROM OLD.tags
   AND NEW.enrichment_status->'tagging_v1' IS NOT DISTINCT FROM OLD.enrichment_status->'tagging_v1' THEN RETURN NULL; END IF;
 PERFORM set_config('app.entity_tag_sync','on',true);
 DELETE FROM public.unified_tag_assignments a USING public.unified_tags t
  WHERE a.tag_id=t.id AND a.entity_id=NEW.id AND a.entity_type IN (v_type,TG_TABLE_NAME)
    AND (NOT t.slug=ANY(coalesce(NEW.tags,'{}')) OR a.entity_type<>v_type);
 INSERT INTO public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,assignment_context,evidence,reviewed_at)
 SELECT t.id,NEW.id,v_type,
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
REVOKE ALL ON FUNCTION api_private.entity_tags_after_write() FROM PUBLIC,anon,authenticated;

-- The shared writer supersedes the narrower kink-only assignment triggers.
DROP TRIGGER IF EXISTS zz_kink_tags_sync_ins ON public.events;
DROP TRIGGER IF EXISTS zz_kink_tags_sync_upd ON public.events;
DROP TRIGGER IF EXISTS zz_kink_tags_sync_ins ON public.venues;
DROP TRIGGER IF EXISTS zz_kink_tags_sync_upd ON public.venues;
CREATE TRIGGER zzzzzzzzz_entity_tags BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_before_write();
CREATE TRIGGER zzzzzzzzz_entity_tags BEFORE INSERT OR UPDATE ON public.venues FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_before_write();
CREATE TRIGGER zzzzzzzzz_entity_tags BEFORE INSERT OR UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_before_write();
CREATE TRIGGER zzzzzzzzz_entity_tags_sync AFTER INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_after_write();
CREATE TRIGGER zzzzzzzzz_entity_tags_sync AFTER INSERT OR UPDATE ON public.venues FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_after_write();
CREATE TRIGGER zzzzzzzzz_entity_tags_sync AFTER INSERT OR UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION api_private.entity_tags_after_write();

CREATE OR REPLACE FUNCTION public.sync_venue_tag_assignment_graph()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_id uuid:=coalesce(NEW.venue_id,OLD.venue_id);
BEGIN
 IF current_setting('app.entity_tag_sync',true)='on' THEN RETURN coalesce(NEW,OLD); END IF;
 UPDATE public.venues v SET tags=coalesce((SELECT array_agg(t.slug ORDER BY t.slug)
   FROM public.venue_tag_assignments a JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active'
   WHERE a.venue_id=v_id),'{}') WHERE v.id=v_id;
 RETURN coalesce(NEW,OLD);
END $$;

CREATE OR REPLACE FUNCTION public.normalize_venue_tags(p_tags text[])
RETURNS text[] LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT coalesce(array_agg(DISTINCT t.slug ORDER BY t.slug),'{}') FROM unnest(coalesce(p_tags,'{}')) s
 JOIN public.unified_tags t ON t.id=public.resolve_entity_tag(s);
$$;

CREATE OR REPLACE FUNCTION public.normalize_event_tags(p_event_type text,p_target_groups text[],p_title text,p_description text)
RETURNS text[] LANGUAGE sql STABLE SET search_path TO '' AS $$
 -- Target groups are explicit structured facts. Text mentioning an identity is
 -- not evidence that an event is intended for that identity.
 SELECT coalesce(array_agg(DISTINCT t.slug ORDER BY t.slug),'{}') FROM unnest(
   coalesce(p_target_groups,'{}')||ARRAY[p_event_type]) s
 JOIN public.unified_tags t ON t.id=public.resolve_entity_tag(s);
$$;

CREATE OR REPLACE FUNCTION api_private.run_entity_tag_reconcile(p_batch integer DEFAULT 100,p_entity_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE r record; v_processed integer:=0; v_changed integer:=0; v_after text[];
 v_prior text:=coalesce(current_setting('app.entity_tag_mode',true),'');
 v_pattern text;
BEGIN
 PERFORM public.assert_admin_or_internal();
 IF p_entity_type IS NOT NULL AND p_entity_type NOT IN ('event','venue','organization') THEN RAISE EXCEPTION 'invalid entity type'; END IF;
 PERFORM set_config('app.entity_tag_mode','legacy',true);
 SELECT string_agg('('||pattern||')','|') INTO v_pattern FROM public.entity_tag_rules;
 FOR r IN
   SELECT * FROM (
     SELECT 'event' type,e.id,e.tags FROM public.events e WHERE (p_entity_type IS NULL OR p_entity_type='event')
       AND e.duplicate_of_id IS NULL AND e.status='active' AND e.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(e.tags)>0 OR coalesce(e.title,'')||' '||coalesce(e.description,'') ~* v_pattern)
     UNION ALL
     SELECT 'venue',v.id,v.tags FROM public.venues v WHERE (p_entity_type IS NULL OR p_entity_type='venue')
       AND v.duplicate_of_id IS NULL AND v.closed_at IS NULL AND v.review_status IS DISTINCT FROM 'archived'
       AND v.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(v.tags)>0 OR coalesce(v.name,'')||' '||coalesce(v.description,'') ~* v_pattern)
     UNION ALL
     SELECT 'organization',o.id,o.tags FROM public.organizations o WHERE (p_entity_type IS NULL OR p_entity_type='organization')
       AND o.duplicate_of_id IS NULL AND o.status='active' AND o.enrichment_status#>>'{tagging_v1,version}' IS DISTINCT FROM '1'
       AND (cardinality(o.tags)>0 OR coalesce(o.name,'')||' '||coalesce(o.description,'') ~* v_pattern)
   ) x ORDER BY type,id LIMIT greatest(0,least(coalesce(p_batch,100),500))
 LOOP
   IF r.type='event' THEN UPDATE public.events SET tags=tags WHERE id=r.id RETURNING tags INTO v_after;
   ELSIF r.type='venue' THEN UPDATE public.venues SET tags=tags WHERE id=r.id RETURNING tags INTO v_after;
   ELSE UPDATE public.organizations SET tags=tags WHERE id=r.id RETURNING tags INTO v_after; END IF;
   v_processed:=v_processed+1; IF r.tags IS DISTINCT FROM v_after THEN v_changed:=v_changed+1; END IF;
 END LOOP;
 PERFORM set_config('app.entity_tag_mode',v_prior,true);
 RETURN jsonb_build_object('processed',v_processed,'changed',v_changed);
END $$;
REVOKE ALL ON FUNCTION api_private.run_entity_tag_reconcile(integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION api_private.run_entity_tag_reconcile(integer,text) TO service_role;
CREATE OR REPLACE FUNCTION public.run_entity_tag_reconcile(p_batch integer DEFAULT 100,p_entity_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$SELECT api_private.run_entity_tag_reconcile($1,$2)$$;
REVOKE ALL ON FUNCTION public.run_entity_tag_reconcile(integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_entity_tag_reconcile(integer,text) TO service_role;

CREATE OR REPLACE FUNCTION public.run_kink_tag_fill(p_batch integer DEFAULT 300)
RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$SELECT api_private.run_entity_tag_reconcile($1,NULL)$$;
REVOKE ALL ON FUNCTION public.run_kink_tag_fill(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_kink_tag_fill(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.run_kink_tag_array_backfill(p_batch integer DEFAULT 300)
RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$SELECT api_private.run_entity_tag_reconcile($1,NULL)$$;
REVOKE ALL ON FUNCTION public.run_kink_tag_array_backfill(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_kink_tag_array_backfill(integer) TO service_role;

CREATE OR REPLACE FUNCTION api_private.entity_tag_source_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_prior text:=coalesce(current_setting('app.entity_tag_mode',true),'');
BEGIN
 IF TG_OP='UPDATE' AND NEW.source_url IS NOT DISTINCT FROM OLD.source_url AND NEW.payload IS NOT DISTINCT FROM OLD.payload THEN RETURN NULL; END IF;
 PERFORM set_config('app.entity_tag_mode','source',true);
 IF TG_TABLE_NAME='event_sources' THEN UPDATE public.events SET tags=tags WHERE id=NEW.event_id;
 ELSE UPDATE public.venues SET tags=tags WHERE id=NEW.venue_id; END IF;
 PERFORM set_config('app.entity_tag_mode',v_prior,true);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION api_private.entity_tag_source_changed() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER entity_tag_source_changed AFTER INSERT OR UPDATE OF source_url,payload ON public.event_sources
 FOR EACH ROW EXECUTE FUNCTION api_private.entity_tag_source_changed();
CREATE TRIGGER entity_tag_source_changed AFTER INSERT OR UPDATE OF source_url,payload ON public.venue_sources
 FOR EACH ROW EXECUTE FUNCTION api_private.entity_tag_source_changed();

CREATE OR REPLACE FUNCTION api_private.entity_tag_review_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_slug text; v_type text:=rtrim(NEW.entity_type,'s');
 v_mode text:=coalesce(current_setting('app.entity_tag_mode',true),'');
 v_reject text:=coalesce(current_setting('app.entity_tag_reject',true),'');
BEGIN
 IF pg_trigger_depth()>1 OR NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status<>'rejected'
   OR NEW.tag_id IS NULL OR v_type NOT IN ('event','venue','organization') THEN RETURN NULL; END IF;
 SELECT slug INTO v_slug FROM public.unified_tags WHERE id=NEW.tag_id;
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
CREATE TRIGGER entity_tag_review_changed AFTER UPDATE OF status ON public.tag_suggestions
 FOR EACH ROW EXECUTE FUNCTION api_private.entity_tag_review_changed();

ALTER TABLE public.kink_filter_terms DROP CONSTRAINT kink_filter_terms_applies_to_check;
ALTER TABLE public.kink_filter_terms ADD CONSTRAINT kink_filter_terms_applies_to_check
 CHECK(cardinality(applies_to)>0 AND applies_to <@ ARRAY['events','venues','organizations']);
UPDATE public.kink_filter_terms SET applies_to=ARRAY['events','venues','organizations'] WHERE term_group='kink';
INSERT INTO public.kink_filter_terms(tag_id,term_group,sort,applies_to,public_without_18,enabled)
 SELECT r.tag_id,'kink',100,ARRAY['events','venues','organizations'],false,true FROM public.entity_tag_rules r
 WHERE r.facet='kink' ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION api_private.get_entity_tag_facets(p_entity_type text,p_entity_id uuid)
RETURNS TABLE(tag_id uuid,slug text,name text,facet text,context text,is_adult boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT DISTINCT t.id,t.slug,t.name,coalesce(a.evidence->>'facet',public.entity_tag_facet(t.id)),a.assignment_context,
   (t.is_adult AND NOT coalesce(k.public_without_18,false))
 FROM public.unified_tag_assignments a JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE a.entity_type=p_entity_type AND a.entity_id=p_entity_id
 AND (t.is_sensitive IS NOT TRUE OR k.enabled OR auth.uid() IS NOT NULL)
 AND CASE p_entity_type
   WHEN 'event' THEN EXISTS(SELECT 1 FROM public.events e WHERE e.id=p_entity_id AND e.status='active' AND e.duplicate_of_id IS NULL AND coalesce(e.review_status,'') NOT IN ('rejected','archived','pending','pending_review') AND (e.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   WHEN 'venue' THEN EXISTS(SELECT 1 FROM public.venues v WHERE v.id=p_entity_id AND v.review_status IS DISTINCT FROM 'archived' AND v.duplicate_of_id IS NULL AND (v.category IS DISTINCT FROM 'cruising' OR auth.uid() IS NOT NULL) AND (v.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   WHEN 'organization' THEN EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_entity_id AND o.status='active' AND o.duplicate_of_id IS NULL AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL))
   ELSE false END
 ORDER BY 4,3;
$$;
REVOKE ALL ON FUNCTION api_private.get_entity_tag_facets(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_private.get_entity_tag_facets(text,uuid) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_entity_tag_facets(p_entity_type text,p_entity_id uuid)
RETURNS TABLE(tag_id uuid,slug text,name text,facet text,context text,is_adult boolean)
LANGUAGE sql STABLE SET search_path TO '' AS $$SELECT * FROM api_private.get_entity_tag_facets($1,$2)$$;
REVOKE ALL ON FUNCTION public.get_entity_tag_facets(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_entity_tag_facets(text,uuid) TO anon,authenticated,service_role;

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
 FROM visible v JOIN public.unified_tag_assignments a ON a.entity_id=v.id AND a.entity_type=v.type
 JOIN public.unified_tags t ON t.id=a.tag_id AND t.status='active' AND t.merged_into_id IS NULL
 LEFT JOIN public.kink_filter_terms k ON k.tag_id=t.id AND k.enabled
 WHERE (p_facet IS NULL OR public.entity_tag_facet(t.id)=p_facet)
   AND (t.is_sensitive IS NOT TRUE OR k.enabled OR auth.uid() IS NOT NULL)
 GROUP BY t.id,k.public_without_18 ORDER BY count(DISTINCT v.id) DESC,t.name LIMIT 300;
$$;
REVOKE ALL ON FUNCTION api_private.entity_tag_options(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_private.entity_tag_options(text,text) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.entity_tag_options(p_entity_type text,p_facet text DEFAULT NULL)
RETURNS TABLE(slug text,name text,facet text,is_adult boolean,entity_count bigint)
LANGUAGE sql STABLE SET search_path TO '' AS $$SELECT * FROM api_private.entity_tag_options($1,$2)$$;
REVOKE ALL ON FUNCTION public.entity_tag_options(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entity_tag_options(text,text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.list_organizations_by_tags(p_tags text[],p_role text DEFAULT NULL,p_limit integer DEFAULT 100,p_q text DEFAULT NULL,p_country_code text DEFAULT NULL,p_country_id uuid DEFAULT NULL)
RETURNS SETOF public.organizations LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT o.* FROM public.organizations o WHERE o.status='active' AND o.duplicate_of_id IS NULL
   AND (o.safety_gated IS FALSE OR auth.uid() IS NOT NULL)
   AND (p_role IS NULL OR p_role=ANY(o.roles))
   AND (p_q IS NULL OR p_q='' OR o.name ILIKE '%'||p_q||'%')
   AND (p_country_id IS NULL OR o.country_id=p_country_id)
   AND (p_country_code IS NULL OR p_country_code='ALL' OR o.country_id=(SELECT id FROM public.countries WHERE upper(code)=upper(p_country_code) LIMIT 1))
   AND (cardinality(coalesce(p_tags,'{}'))=0 OR o.tags @> p_tags)
 ORDER BY o.completeness_score DESC NULLS LAST,o.name LIMIT greatest(0,least(coalesce(p_limit,100),100));
$$;
REVOKE ALL ON FUNCTION public.list_organizations_by_tags(text[],text,integer,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_organizations_by_tags(text[],text,integer,text,text,uuid) TO anon,authenticated,service_role;

-- Continue bounded historical repair, alongside immediate source-write guards.
SELECT cron.schedule('entity_tag_reconcile','*/5 * * * *',$cron$SELECT public.run_entity_tag_reconcile(200);$cron$);
