-- Verified editorial references are already readable through get_tag_reference_links.
-- is_public is reserved for formal legal/clinical citations; using it as the
-- only source predicate falsely flags sourced editorial articles.
-- Do not publish private source rows or manufacture review attestations.
CREATE OR REPLACE VIEW public.admin_review_tag_editorial_issues AS
 WITH base AS (
         SELECT t.id,
            t.name,
            t.slug,
            t.description,
            t.image_url,
            t.usage_count,
            t.category,
            t.created_at,
            t.updated_at,
            t.category_id,
            t.wikipedia_url,
            t.status,
            t.merged_into_id,
            t.deprecated_at,
            t.deprecation_reason,
            t.scientific_data,
            t.wolfram_enriched_at,
            t.short_description,
            t.long_description,
            t.image_alt,
            t.image_source,
            t.image_license,
            t.image_attribution,
            t.image_prompt,
            t.wikidata_id,
            t.verification_status,
            t.confidence_score,
            t.last_verified_at,
            t.is_sensitive,
            t.sensitive_topics,
            t.human_reviewed,
            t.is_adult,
            t.entity_kind,
            t.name_i18n,
            t.description_i18n,
            t.image_alt_i18n,
            t.image_attribution_i18n,
            t.seo_indexable,
            t.quality_score,
            t.quality_breakdown,
            t.last_quality_at,
            t.prose_reviewed_at,
            t.seo_deindex_reason,
            t.publication_role,
            t.publication_role_reviewed_at,
            t.publication_role_review_note,
            t.ontology_review_status,
            t.ontology_reviewed_at,
            t.canonical_entity_type,
            t.canonical_entity_id,
            t.canonical_entity_path,
            t.canonical_entity_reviewed_at,
            t.restoration_review_required,
            t.restoration_previous_reason,
            t.restoration_original_entity_kind,
            t.restoration_started_at,
            t.source_required,
            t.source_requirement_reason,
            t.source_review_status,
            t.source_reviewed_at,
            t.source_review_note,
            t.localisation_review_status,
            t.localisation_reviewed_at,
            t.localisation_review_note,
            t.description_i18n_candidates,
            t.image_explicit,
            t.enrichment_status,
            (EXISTS ( SELECT 1
                   FROM tag_sources s
                  WHERE s.tag_id = t.id AND (coalesce(s.is_public,false) or (t.source_review_status='complete' and s.verified_at is not null and s.source_type like 'editorial%' and s.source_url ~ '^https?://' and nullif(btrim(s.claim_summary),'') is not null)))) AS has_source,
            (EXISTS ( SELECT 1
                   FROM tag_relations r
                  WHERE r.source_tag_id = t.id AND r.review_status = 'approved'::text)) AS has_relation
           FROM unified_tags t
          WHERE t.status = 'active'::text
        ), issues AS (
         SELECT b.id,
            b.name,
            b.slug,
            b.description,
            b.image_url,
            b.usage_count,
            b.category,
            b.created_at,
            b.updated_at,
            b.category_id,
            b.wikipedia_url,
            b.status,
            b.merged_into_id,
            b.deprecated_at,
            b.deprecation_reason,
            b.scientific_data,
            b.wolfram_enriched_at,
            b.short_description,
            b.long_description,
            b.image_alt,
            b.image_source,
            b.image_license,
            b.image_attribution,
            b.image_prompt,
            b.wikidata_id,
            b.verification_status,
            b.confidence_score,
            b.last_verified_at,
            b.is_sensitive,
            b.sensitive_topics,
            b.human_reviewed,
            b.is_adult,
            b.entity_kind,
            b.name_i18n,
            b.description_i18n,
            b.image_alt_i18n,
            b.image_attribution_i18n,
            b.seo_indexable,
            b.quality_score,
            b.quality_breakdown,
            b.last_quality_at,
            b.prose_reviewed_at,
            b.seo_deindex_reason,
            b.publication_role,
            b.publication_role_reviewed_at,
            b.publication_role_review_note,
            b.ontology_review_status,
            b.ontology_reviewed_at,
            b.canonical_entity_type,
            b.canonical_entity_id,
            b.canonical_entity_path,
            b.canonical_entity_reviewed_at,
            b.restoration_review_required,
            b.restoration_previous_reason,
            b.restoration_original_entity_kind,
            b.restoration_started_at,
            b.source_required,
            b.source_requirement_reason,
            b.source_review_status,
            b.source_reviewed_at,
            b.source_review_note,
            b.localisation_review_status,
            b.localisation_reviewed_at,
            b.localisation_review_note,
            b.description_i18n_candidates,
            b.image_explicit,
            b.enrichment_status,
            b.has_source,
            b.has_relation,
            v.issue_code,
            v.evidence,
                CASE
                    WHEN b.source_required THEN 'high'::text
                    WHEN COALESCE(b.usage_count, 0) >= 25 THEN 'medium'::text
                    ELSE 'normal'::text
                END AS risk,
                CASE v.issue_code
                    WHEN 'high_risk_missing_source'::text THEN '7000000000'::bigint
                    WHEN 'article_missing_description'::text THEN '6000000000'::bigint
                    WHEN 'article_missing_primary_category'::text THEN '5000000000'::bigint
                    WHEN 'article_unreviewed_prose'::text THEN '4000000000'::bigint
                    WHEN 'article_ontology_unreviewed'::text THEN '3000000000'::bigint
                    WHEN 'article_localisation_unreviewed'::text THEN '2500000000'::bigint
                    ELSE 2000000000::bigint
                END + COALESCE(b.usage_count, 0) AS priority
           FROM base b
             CROSS JOIN LATERAL ( VALUES ('article_missing_description'::text,jsonb_build_object('short_candidate', b.short_description),b.publication_role = 'article'::text AND NOT tag_has_prose(b.description, b.short_description)), ('article_missing_primary_category'::text,jsonb_build_object('category_id', b.category_id),b.publication_role = 'article'::text AND b.category_id IS NULL), ('article_unreviewed_prose'::text,jsonb_build_object('prose_reviewed_at', b.prose_reviewed_at),b.publication_role = 'article'::text AND b.description IS NOT NULL AND b.prose_reviewed_at IS NULL), ('high_risk_missing_source'::text,jsonb_build_object('reason', b.source_requirement_reason, 'status', b.source_review_status),b.publication_role = 'article'::text AND b.source_required AND NOT b.has_source), ('article_ontology_unreviewed'::text,jsonb_build_object('ontology_review_status', b.ontology_review_status),b.publication_role = 'article'::text AND b.ontology_review_status = 'pending'::text AND NOT b.has_relation), ('article_localisation_unreviewed'::text,jsonb_build_object('localisation_review_status', b.localisation_review_status),b.publication_role = 'article'::text AND b.prose_reviewed_at IS NOT NULL AND b.localisation_review_status = 'pending'::text), ('utility_indexable'::text,jsonb_build_object('seo_indexable', b.seo_indexable),b.publication_role = 'utility'::text AND b.seo_indexable), ('redirect_indexable'::text,jsonb_build_object('seo_indexable', b.seo_indexable),b.publication_role = 'entity_redirect'::text AND b.seo_indexable)) v(issue_code, evidence, applies)
          WHERE v.applies
        )
 SELECT id,
    name,
    slug,
    description,
    image_url,
    usage_count,
    category,
    created_at,
    updated_at,
    category_id,
    wikipedia_url,
    status,
    merged_into_id,
    deprecated_at,
    deprecation_reason,
    scientific_data,
    wolfram_enriched_at,
    short_description,
    long_description,
    image_alt,
    image_source,
    image_license,
    image_attribution,
    image_prompt,
    wikidata_id,
    verification_status,
    confidence_score,
    last_verified_at,
    is_sensitive,
    sensitive_topics,
    human_reviewed,
    is_adult,
    entity_kind,
    name_i18n,
    description_i18n,
    image_alt_i18n,
    image_attribution_i18n,
    seo_indexable,
    quality_score,
    quality_breakdown,
    last_quality_at,
    prose_reviewed_at,
    seo_deindex_reason,
    publication_role,
    publication_role_reviewed_at,
    publication_role_review_note,
    ontology_review_status,
    ontology_reviewed_at,
    canonical_entity_type,
    canonical_entity_id,
    canonical_entity_path,
    canonical_entity_reviewed_at,
    restoration_review_required,
    restoration_previous_reason,
    restoration_original_entity_kind,
    restoration_started_at,
    source_required,
    source_requirement_reason,
    source_review_status,
    source_reviewed_at,
    source_review_note,
    localisation_review_status,
    localisation_reviewed_at,
    localisation_review_note,
    description_i18n_candidates,
    image_explicit,
    enrichment_status,
    has_source,
    has_relation,
    issue_code,
    evidence,
    risk,
    priority
   FROM issues;
CREATE OR REPLACE FUNCTION api_private.tag_editorial_queue(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_issue_code text DEFAULT NULL::text)
 RETURNS TABLE(total_count bigint, tag_id uuid, slug text, name text, publication_role text, entity_kind tag_entity_kind, category text, description text, short_description text, long_description text, usage integer, risk text, issue_code text, evidence jsonb, priority bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_admin_or_internal();
  return query
  with base as (
    select t.*,
      exists(select 1 from public.tag_sources s
        where s.tag_id=t.id and (coalesce(s.is_public,false) or (t.source_review_status='complete' and s.verified_at is not null and s.source_type like 'editorial%' and s.source_url ~ '^https?://' and nullif(btrim(s.claim_summary),'') is not null))) as has_source,
      exists(select 1 from public.tag_relations r
        where r.source_tag_id=t.id and r.review_status='approved') as has_relation
    from public.unified_tags t where t.status='active'
  ), issues as (
    select b.*,v.issue_code,v.evidence,
      case when b.source_required then 'high'
        when coalesce(b.usage_count,0)>=25 then 'medium' else 'normal' end as risk,
      case v.issue_code
        when 'high_risk_missing_source' then 7000000000
        when 'article_missing_description' then 6000000000
        when 'article_missing_primary_category' then 5000000000
        when 'article_unreviewed_prose' then 4000000000
        when 'article_ontology_unreviewed' then 3000000000
        when 'article_localisation_unreviewed' then 2500000000
        else 2000000000 end + coalesce(b.usage_count,0) as priority
    from base b
    cross join lateral (values
      ('article_missing_description',jsonb_build_object(
        'short_candidate',b.short_description),b.publication_role='article'
          and not public.tag_has_prose(b.description,b.short_description)),
      ('article_missing_primary_category',jsonb_build_object(
        'category_id',b.category_id),b.publication_role='article' and b.category_id is null),
      ('article_unreviewed_prose',jsonb_build_object(
        'prose_reviewed_at',b.prose_reviewed_at),b.publication_role='article'
          and b.description is not null and b.prose_reviewed_at is null),
      ('high_risk_missing_source',jsonb_build_object(
        'reason',b.source_requirement_reason,'status',b.source_review_status),
          b.publication_role='article' and b.source_required and not b.has_source),
      ('article_ontology_unreviewed',jsonb_build_object(
        'ontology_review_status',b.ontology_review_status),b.publication_role='article'
          and b.ontology_review_status='pending' and not b.has_relation),
      ('article_localisation_unreviewed',jsonb_build_object(
        'localisation_review_status',b.localisation_review_status),b.publication_role='article'
          and b.prose_reviewed_at is not null and b.localisation_review_status='pending'),
      ('utility_indexable',jsonb_build_object(
        'seo_indexable',b.seo_indexable),b.publication_role='utility' and b.seo_indexable),
      ('redirect_indexable',jsonb_build_object(
        'seo_indexable',b.seo_indexable),b.publication_role='entity_redirect' and b.seo_indexable)
    ) v(issue_code,evidence,applies)
    where v.applies and (p_issue_code is null or v.issue_code=p_issue_code)
  ), paged as (
    select i.*,count(*) over() total_count from issues i
    order by i.priority desc,i.slug
    limit greatest(1,least(p_limit,100)) offset greatest(p_offset,0)
  )
  select p.total_count,p.id,p.slug,p.name,p.publication_role,p.entity_kind,
    p.category,p.description,p.short_description,p.long_description,
    coalesce(p.usage_count,0),p.risk,p.issue_code,p.evidence,p.priority
  from paged p order by p.priority desc,p.slug;
end;
$function$
;

CREATE OR REPLACE FUNCTION api_private.tag_quality_scorecard_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_result jsonb;
begin
  perform public.assert_admin_or_internal();
  with active as (
    select t.*,
      exists(select 1 from public.tag_sources s
        where s.tag_id=t.id and (coalesce(s.is_public,false) or (t.source_review_status='complete' and s.verified_at is not null and s.source_type like 'editorial%' and s.source_url ~ '^https?://' and nullif(btrim(s.claim_summary),'') is not null))) as has_public_source,
      exists(select 1 from public.tag_relations r
        where r.source_tag_id=t.id and r.review_status='approved') as has_relation,
      exists(select 1 from jsonb_each_text(coalesce(t.description_i18n_candidates,'{}')) x
        where nullif(btrim(x.value),'') is not null) as has_locale_candidate,
      exists(select 1 from jsonb_each_text(coalesce(t.description_i18n,'{}')) x
        where nullif(btrim(x.value),'') is not null) as has_reviewed_locale
    from public.unified_tags t where t.status='active'
  ), ranked as (
    select a.*, row_number() over (
      order by coalesce(usage_count,0) desc, id
    ) as public_rank
    from active a
    where publication_role='article' and seo_indexable
  )
  select jsonb_build_object(
    'active_total', (select count(*) from active),
    'roles', jsonb_build_object(
      'article',(select count(*) from active where publication_role='article'),
      'utility',(select count(*) from active where publication_role='utility'),
      'entity_redirect',(select count(*) from active where publication_role='entity_redirect')
    ),
    'article', jsonb_build_object(
      'total',(select count(*) from active where publication_role='article'),
      'published',(select count(*) from active where publication_role='article' and seo_indexable),
      'definition_complete',(select count(*) from active where publication_role='article' and public.tag_has_prose(description,short_description)),
      'category_complete',(select count(*) from active where publication_role='article' and category_id is not null),
      'review_complete',(select count(*) from active where publication_role='article' and prose_reviewed_at is not null),
      'source_decision_complete',(select count(*) from active where publication_role='article' and source_review_status not in ('pending','required_missing')),
      'ontology_complete',(select count(*) from active where publication_role='article' and ontology_review_status in ('reviewed','none_applicable')),
      'localisation_decision_complete',(select count(*) from active where publication_role='article' and localisation_review_status <> 'pending')
    ),
    'utility', jsonb_build_object(
      'total',(select count(*) from active where publication_role='utility'),
      'named',(select count(*) from active where publication_role='utility' and nullif(btrim(name),'') is not null and nullif(btrim(slug),'') is not null),
      'namespace_owned',(select count(*) from active where publication_role='utility' and entity_kind is not null),
      'valid_usage',(select count(*) from active where publication_role='utility' and coalesce(usage_count,0)>0),
      'non_public',(select count(*) from active where publication_role='utility' and not seo_indexable)
    ),
    'redirect', jsonb_build_object(
      'total',(select count(*) from active where publication_role='entity_redirect'),
      'valid_target',(select count(*) from active where publication_role='entity_redirect' and canonical_entity_type is not null and canonical_entity_id is not null and canonical_entity_path is not null),
      'non_competing',(select count(*) from active where publication_role='entity_redirect' and not seo_indexable)
    ),
    'top500', jsonb_build_object(
      'total',(select count(*) from ranked where public_rank<=500),
      'definition_complete',(select count(*) from ranked where public_rank<=500 and public.tag_has_prose(description,short_description)),
      'category_complete',(select count(*) from ranked where public_rank<=500 and category_id is not null),
      'review_complete',(select count(*) from ranked where public_rank<=500 and prose_reviewed_at is not null),
      'source_decision_complete',(select count(*) from ranked where public_rank<=500 and source_review_status not in ('pending','required_missing')),
      'ontology_complete',(select count(*) from ranked where public_rank<=500 and ontology_review_status in ('reviewed','none_applicable')),
      'localisation_decision_complete',(select count(*) from ranked where public_rank<=500 and localisation_review_status<>'pending')
    ),
    'localisation', jsonb_build_object(
      'candidate',(select count(*) from active where publication_role='article' and has_locale_candidate),
      'reviewed',(select count(*) from active where publication_role='article' and has_reviewed_locale),
      'deferred',(select count(*) from active where publication_role='article' and localisation_review_status='deferred')
    ),
    'issues', jsonb_build_object(
      'article_missing_description',(select count(*) from active where publication_role='article' and not public.tag_has_prose(description,short_description)),
      'article_missing_category',(select count(*) from active where publication_role='article' and category_id is null),
      'article_unreviewed',(select count(*) from active where publication_role='article' and prose_reviewed_at is null),
      'published_high_risk_missing_source',(select count(*) from active where publication_role='article' and seo_indexable and source_required and not has_public_source),
      'ontology_pending',(select count(*) from active where publication_role='article' and ontology_review_status='pending'),
      'localisation_pending',(select count(*) from active where publication_role='article' and localisation_review_status='pending'),
      'utility_indexable',(select count(*) from active where publication_role='utility' and seo_indexable),
      'redirect_indexable',(select count(*) from active where publication_role='entity_redirect' and seo_indexable),
      'restoration_review_pending',(select count(*) from active where restoration_review_required)
    ),
    'oldest_unresolved_at',(select min(created_at) from active where publication_role='article' and (
      not public.tag_has_prose(description,short_description) or category_id is null
      or prose_reviewed_at is null or source_review_status='required_missing'
      or ontology_review_status='pending' or localisation_review_status='pending')),
    'categories',(select coalesce(jsonb_agg(jsonb_build_object(
      'category',category,'articles',articles,'missing_description',missing_description,
      'weak_definition',weak_definition,'sensitive_unreviewed',high_risk_unpublished
    ) order by high_risk_unpublished desc, missing_description desc, category),'[]'::jsonb)
    from (select coalesce(category,'Uncategorised') category,count(*) articles,
      count(*) filter(where not public.tag_has_prose(description,short_description)) missing_description,
      count(*) filter(where description is not null and length(btrim(description))<80) weak_definition,
      count(*) filter(where source_required and not seo_indexable) high_risk_unpublished
      from active where publication_role='article' group by coalesce(category,'Uncategorised')) g)
  ) into v_result;
  return v_result;
end;
$function$
;
