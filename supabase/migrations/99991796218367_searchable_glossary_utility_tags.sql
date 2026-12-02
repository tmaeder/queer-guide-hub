-- On-site search must find active glossary vocabulary already available at /tags/.
-- SEO eligibility and editorial publication remain governed by unified_tags.
CREATE OR REPLACE FUNCTION public.search_documents_index_tags(p_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET plan_cache_mode TO 'force_custom_plan'
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
begin

  insert into public.search_documents
    (doc_id,entity_type,entity_id,title,description,search_tsv,facets,geog,
     trust_score,liveness_status,is_featured,quality_score,closed_at,start_date,end_date,
     is_free,price_min,price_max,slug,image_url,city,country,content_language,updated_at)
  select 'tag:'||t.id,'tag',t.id,t.name,t.description,
       setweight(to_tsvector('simple',unaccent(coalesce(t.name,''))),'A')
    || setweight(to_tsvector('simple',unaccent(coalesce(t.category,''))),'B')
    || setweight(to_tsvector('simple',unaccent(coalesce(t.description,''))),'D')
    || public.i18n_to_tsv(t.name_i18n,'A') || public.i18n_to_tsv(t.description_i18n,'D')
    || setweight(to_tsvector('simple',unaccent(coalesce(
         (select string_agg(a.alias_name,' ')
          from public.tag_aliases a
          join public.search_synonyms s on s.tag_alias_id=a.id and s.status='active'
          where a.canonical_tag_id=t.id),''))),'A'),
    jsonb_strip_nulls(jsonb_build_object(
      'category',t.category,'entity_kind',t.entity_kind,
      'tags',(select to_jsonb(array_agg(distinct t2.slug))
              from public.tag_assignments_norm a2
              join public.unified_tags t2 on t2.id=a2.tag_id
              where a2.entity_id=t.id and a2.entity_type='tag' and t2.slug is not null))),
    null::geography,null::smallint,'live',false,null::smallint,null::timestamptz,
    null::timestamptz,null::timestamptz,null::boolean,null::numeric,null::numeric,
    t.slug,t.image_url,null::text,null::text,null::text,now()
  from public.unified_tags t
  where t.status='active' and t.merged_into_id is null and t.deprecated_at is null
    and t.publication_role in ('article', 'utility') and not t.restoration_review_required
    and (p_id is null or t.id=p_id)
  on conflict(entity_type,entity_id) do update set
    title=excluded.title,description=excluded.description,search_tsv=excluded.search_tsv,
    facets=excluded.facets,slug=excluded.slug,
    image_url=excluded.image_url,updated_at=now();

end;
$function$
;

drop trigger if exists trg_search_documents_tag on public.unified_tags;
create trigger trg_search_documents_tag
after insert or delete or update of name, short_description, description,
  name_i18n, description_i18n, category, slug, image_url, entity_kind,
  merged_into_id, deprecated_at, status, publication_role, restoration_review_required
on public.unified_tags for each row execute function public.search_documents_sync('tag');

-- Queue the backfill in bounded batches: new documents also populate the
-- HNSW vector index, so rebuilding every tag in this DDL transaction is costly.
insert into public.search_reindex_queue(entity_type, entity_id)
select 'tag', t.id from public.unified_tags t
where t.status='active' and t.merged_into_id is null and t.deprecated_at is null
  and t.publication_role in ('article', 'utility') and not t.restoration_review_required
  and not exists (select 1 from public.search_documents d where d.entity_type='tag' and d.entity_id=t.id)
  and not exists (select 1 from public.search_reindex_queue q where q.entity_type='tag' and q.entity_id=t.id);
