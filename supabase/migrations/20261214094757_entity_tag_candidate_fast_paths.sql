-- Indexed canonical hits avoid scanning names and aliases for every stored slug.
CREATE OR REPLACE FUNCTION public.resolve_entity_tag(p_value text)
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE needle text:=lower(btrim(p_value)); found_id uuid; ids uuid[]; visited uuid[]:='{}'; item record; hop integer;
BEGIN
 IF needle IS NULL OR needle='' THEN RETURN NULL; END IF;
 SELECT t.id INTO found_id FROM public.unified_tags t WHERE t.slug=needle AND t.status='active'
   AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor');
 IF FOUND THEN RETURN found_id; END IF;
 SELECT t.merged_into_id INTO found_id FROM public.unified_tags t WHERE t.slug=needle AND t.status='merged';
 IF FOUND THEN
   FOR hop IN 1..10 LOOP
     EXIT WHEN found_id IS NULL OR found_id=ANY(visited);
     visited:=array_append(visited,found_id);
     SELECT t.id,t.status,t.merged_into_id,t.entity_kind::text kind INTO item FROM public.unified_tags t WHERE t.id=found_id;
     EXIT WHEN NOT FOUND;
     IF item.status='active' AND item.merged_into_id IS NULL AND item.kind IN ('concept','descriptor') THEN RETURN item.id; END IF;
     EXIT WHEN item.status<>'merged';
     found_id:=item.merged_into_id;
   END LOOP;
 END IF;
 SELECT array_agg(DISTINCT t.id) INTO ids FROM public.unified_tags t WHERE lower(t.name)=needle
   AND t.status='active' AND t.merged_into_id IS NULL AND t.entity_kind::text IN ('concept','descriptor');
 IF cardinality(ids)=1 THEN RETURN ids[1]; ELSIF cardinality(ids)>1 THEN RETURN NULL; END IF;
 SELECT array_agg(DISTINCT t.id) INTO ids FROM public.tag_aliases a JOIN public.unified_tags t ON t.id=a.canonical_tag_id
  WHERE a.review_status='approved' AND t.status='active' AND t.merged_into_id IS NULL
    AND t.entity_kind::text IN ('concept','descriptor')
    AND (lower(btrim(a.alias_name))=needle OR lower(btrim(a.alias_slug))=needle);
 IF cardinality(ids)=1 THEN RETURN ids[1]; END IF;
 RETURN NULL;
END $$;

-- Materialize positive matches before compiling bounded negation expressions.
CREATE OR REPLACE FUNCTION public.entity_tag_candidates(p_type text,p_title text,p_description text,p_url text)
RETURNS TABLE(tag_id uuid,slug text,facet text,context text,excerpt text,source_url text,auto_apply boolean,fingerprint text)
LANGUAGE sql STABLE SET search_path TO '' AS $$
 WITH sentences AS (
   SELECT btrim(s) sentence,origin FROM (
     SELECT split_part(coalesce(p_title,''),'@',1) s,'title' origin
     UNION ALL SELECT regexp_split_to_table(regexp_replace(coalesce(p_description,''),'<[^>]+>',' ','g'),'[.!?\n]+'),'description'
   ) x WHERE length(btrim(s))>0
 ), matched AS MATERIALIZED (
   SELECT r.tag_id,t.slug,r.facet,r.pattern,r.context_pattern,s.sentence,s.origin
   FROM public.entity_tag_rules r JOIN public.unified_tags t ON t.id=r.tag_id AND t.status='active' AND t.merged_into_id IS NULL
   JOIN sentences s ON s.sentence ~* r.pattern
 ), hits AS (
   SELECT r.tag_id,r.slug,r.facet,r.sentence,r.origin,
     CASE WHEN p_type='organization' AND r.facet='kink' THEN 'community-focus'
          WHEN r.facet='kink' AND r.sentence ~* '\mdress[- ]?code\M' THEN 'dress-code'
          WHEN p_type='venue' AND r.facet='kink' AND r.sentence ~* '\m(dungeon|equipment|rooms?)\M' THEN 'facility'
          WHEN r.facet='kink' AND r.sentence ~* '\m(play|dungeon|equipment)\M' THEN 'play'
          WHEN r.facet='kink' THEN 'theme' ELSE r.facet END ctx,
     (r.context_pattern IS NULL OR r.sentence ~* r.context_pattern)
       AND coalesce(p_url,'') ~ '^https?://'
       AND r.sentence !~* '\m(held at|takes place at|hosted by|next to|nearby|opposite|formerly|used to|once hosted)\M'
       AND (p_type<>'venue' OR r.origin='title' OR
         r.sentence !~* '\m(this (saturday|sunday|friday)|on (saturday|sunday|friday))\M')
       AND (p_type<>'venue' OR r.origin='title' OR
         r.sentence !~* '\m(party|event|festival|tonight)\M' OR
         r.sentence ~* '\m(regular\w*|weekly|every|dedicated|facilities|dungeon|equipped)\M') supported
   FROM matched r
   WHERE NOT r.sentence ~* ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^,;:]{0,35}'||r.pattern)
     AND NOT r.sentence ~* (r.pattern||'[^,;:]{0,20}\m(prohibited|banned|forbidden|not allowed|unavailable|verboten)\M')
     AND NOT (r.facet='service' AND p_type='event' AND r.sentence ~* '\m(fundraiser|fundraising|benefit|raising money)\M')
 ), best AS (
   SELECT DISTINCT ON (tag_id) * FROM hits ORDER BY tag_id,supported DESC,(origin='title') DESC,length(sentence)
 )
 SELECT tag_id,slug,facet,ctx,left(sentence,1000),p_url,supported,
        md5(tag_id::text||'|'||ctx||'|'||sentence||'|'||coalesce(p_url,'')) FROM best;
$$;

