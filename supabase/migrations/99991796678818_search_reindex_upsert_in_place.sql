-- search_reindex_drain: update search documents in place instead of
-- deleting and re-inserting them.
--
-- Measured 2026-12-07 on prod. The cron ran every minute and averaged ~20 s
-- (~30,500 s/day of DB time) to drain a queue that holds a handful of rows.
-- The time is not overhead outside the function (a 7.8 s run reported
-- elapsed_ms 7,656); it is the per-row cost of the reindex itself:
--
--   * the drain deleted the search_documents row before calling the indexer.
--     search_embeddings.doc_id references it ON DELETE CASCADE, so every
--     reindex also deleted the embedding, and the AFTER INSERT trigger
--     trg_sd_pull_embedding then inserted it again into the 902 MB HNSW index
--     (623 ms of an 839 ms insert in one EXPLAIN ANALYZE);
--   * the insert then rebuilt entries in all 16 indexes on search_documents
--     (two GIN, three GiST), even when nothing about the row had changed.
--
-- Every indexer already upserts ON CONFLICT (entity_type, entity_id) DO UPDATE
-- (checked for all 17), so the delete is unnecessary for rows that stay in
-- search. It only matters for rows the indexer no longer produces (merged,
-- archived, gated out, ...). The drain now records the row's ctid before
-- calling the indexer and deletes the row afterwards only if the indexer did
-- not touch it (an upsert always writes a new tuple version, so a changed ctid
-- means the indexer kept the row). Embeddings of existing rows are kept in
-- sync by trg_search_documents_embedding on content_embeddings; a row that
-- lacks one is still filled from content_embeddings here, as the old delete
-- path did by accident.
--
-- search_documents_index_marketplace deleted its own row before inserting it,
-- so marketplace (~95% of the queue in a 60 s sample: 485 of 527 rows) kept
-- paying the full cost. It now deletes only when called for all rows
-- (p_id null, the rebuild path) or when the listing no longer qualifies.
--
-- A/B on 24 prod entities in a rolled-back transaction: delete + index 38.3 s,
-- upsert in place 6.3 s.

create or replace function public.search_reindex_drain(p_limit integer default 1000)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  r record;
  v_started_at timestamptz := clock_timestamp();
  v_claimed integer := 0;
  v_done integer := 0;
  v_failed integer := 0;
  v_gc integer := 0;
  v_remaining integer := 0;
  v_elapsed_ms integer := 0;
  v_oldest_pending_seconds integer;
  v_stopped_for_budget boolean := false;
  v_ctid tid;
begin
  if not pg_try_advisory_xact_lock(hashtext('search_reindex_drain')) then
    return jsonb_build_object('skipped', true, 'reason', 'already_running');
  end if;

  loop
    exit when v_claimed >= least(greatest(coalesce(p_limit, 1), 1), 400);

    v_elapsed_ms := floor(extract(epoch from (clock_timestamp() - v_started_at)) * 1000)::integer;
    if v_elapsed_ms >= 75000 then
      v_stopped_for_budget := true;
      exit;
    end if;

    with target as (
      select entity_type, entity_id
      from public.search_reindex_queue
      order by id
      limit 1
      for update skip locked
    ), claimed as (
      delete from public.search_reindex_queue q
      using target t
      where q.entity_type = t.entity_type and q.entity_id = t.entity_id
      returning q.entity_type, q.entity_id
    )
    select entity_type, entity_id into r
    from claimed
    limit 1;

    exit when not found;
    v_claimed := v_claimed + 1;

    begin
      v_ctid := null;
      select d.ctid into v_ctid from public.search_documents d
      where d.entity_type = r.entity_type and d.entity_id = r.entity_id;

      case r.entity_type
        when 'venue' then perform public.search_documents_index_venues(r.entity_id);
        when 'event' then perform public.search_documents_index_events(r.entity_id);
        when 'city' then perform public.search_documents_index_cities(r.entity_id);
        when 'country' then perform public.search_documents_index_countries(r.entity_id);
        when 'news' then perform public.search_documents_index_news(r.entity_id);
        when 'marketplace' then perform public.search_documents_index_marketplace(r.entity_id);
        when 'personality' then perform public.search_documents_index_personalities(r.entity_id);
        when 'tag' then perform public.search_documents_index_tags(r.entity_id);
        when 'queer_village' then perform public.search_documents_index_villages(r.entity_id);
        when 'group' then perform public.search_documents_index_groups(r.entity_id);
        when 'organization' then perform public.search_documents_index_organizations(r.entity_id);
        when 'milestone' then perform public.search_documents_index_milestones(r.entity_id);
        when 'guide' then perform public.search_documents_index_guides(r.entity_id);
        when 'landmark' then perform public.search_documents_index_landmarks(r.entity_id);
        when 'cultural_node' then perform public.search_documents_index_cultural_nodes(r.entity_id);
        when 'hotel' then perform public.search_documents_index_hotels(r.entity_id);
        when 'festival' then perform public.search_documents_index_festivals(r.entity_id);
        else raise exception 'Unsupported search entity type: %', r.entity_type;
      end case;

      -- The indexer did not write the row, so it no longer belongs in search.
      if v_ctid is not null then
        delete from public.search_documents d
        where d.entity_type = r.entity_type and d.entity_id = r.entity_id and d.ctid = v_ctid;
      end if;

      insert into public.search_embeddings (doc_id, embedding)
      select d.doc_id, ce.embedding
        from public.search_documents d
        join public.content_embeddings ce
          on ce.content_type = d.entity_type and ce.content_id = d.entity_id
       where d.entity_type = r.entity_type and d.entity_id = r.entity_id
         and ce.embedding is not null
         and extensions.vector_dims(ce.embedding) = 1024
         and not exists (select 1 from public.search_embeddings se where se.doc_id = d.doc_id)
      on conflict (doc_id) do nothing;

      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed + 1;
      insert into public.search_reindex_queue (entity_type, entity_id)
      values (r.entity_type, r.entity_id);
    end;
  end loop;

  with expired as materialized (
    select id from public.search_reindex_queue
    where created_at < now() - interval '7 days'
    order by created_at,id limit 500 for update skip locked
  )
  delete from public.search_reindex_queue q using expired e where q.id=e.id;
  get diagnostics v_gc = row_count;

  select count(*),
         extract(epoch from (now() - min(created_at)))::integer
  into v_remaining, v_oldest_pending_seconds
  from public.search_reindex_queue;

  v_elapsed_ms := floor(extract(epoch from (clock_timestamp() - v_started_at)) * 1000)::integer;

  insert into public.search_reindex_drain_stats as s (
    singleton, ran_at, claimed, reindexed, failed, gc, remaining,
    total_claimed, total_failed, elapsed_ms, stopped_for_budget,
    oldest_pending_seconds, total_budget_stops
  ) values (
    true, now(), v_claimed, v_done, v_failed, v_gc, v_remaining,
    v_claimed, v_failed, v_elapsed_ms, v_stopped_for_budget,
    v_oldest_pending_seconds, case when v_stopped_for_budget then 1 else 0 end
  )
  on conflict (singleton) do update
  set ran_at = excluded.ran_at,
      claimed = excluded.claimed,
      reindexed = excluded.reindexed,
      failed = excluded.failed,
      gc = excluded.gc,
      remaining = excluded.remaining,
      total_claimed = s.total_claimed + excluded.claimed,
      total_failed = s.total_failed + excluded.failed,
      elapsed_ms = excluded.elapsed_ms,
      stopped_for_budget = excluded.stopped_for_budget,
      oldest_pending_seconds = excluded.oldest_pending_seconds,
      total_budget_stops = s.total_budget_stops + excluded.total_budget_stops;

  return jsonb_build_object(
    'claimed', v_claimed,
    'reindexed', v_done,
    'failed', v_failed,
    'gc', v_gc,
    'remaining', v_remaining,
    'elapsed_ms', v_elapsed_ms,
    'stopped_for_budget', v_stopped_for_budget,
    'oldest_pending_seconds', v_oldest_pending_seconds
  );
end;
$function$;

create or replace function public.search_documents_index_marketplace(p_id uuid default null::uuid)
 returns void
 language plpgsql
 security definer
 set plan_cache_mode to 'force_custom_plan'
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
begin

  -- A full rebuild clears every row first. A single listing is deleted only
  -- when it no longer qualifies; otherwise the upsert below updates it in place.
  DELETE FROM public.search_documents
  WHERE entity_type = 'marketplace'
    AND (p_id IS NULL OR (entity_id = p_id AND NOT EXISTS (
      SELECT 1 FROM public.marketplace_listings m
      JOIN public.image_assets ia ON ia.id = m.overview_image_asset_id
      WHERE m.id = p_id
        AND m.overview_eligible
        AND coalesce(m.content_rating,'sfw') IN ('sfw','suggestive'))));

  INSERT INTO public.search_documents
    (doc_id, entity_type, entity_id, title, description, search_tsv, facets, geog,
     trust_score, liveness_status, is_featured, quality_score, closed_at,
     start_date, end_date, is_free, price_min, price_max, slug, image_url,
     city, country, content_language, updated_at)
  SELECT 'marketplace:'||m.id, 'marketplace', m.id, m.title, m.description,
       setweight(to_tsvector('simple', unaccent(coalesce(m.title,''))),'A')
    || setweight(to_tsvector('simple', unaccent(coalesce(m.business_name,''))),'B')
    || setweight(to_tsvector('simple', unaccent(coalesce(m.brand,''))),'B')
    || setweight(to_tsvector('simple', unaccent(coalesce(m.category,''))),'B')
    || setweight(to_tsvector('simple', unaccent(coalesce(m.subcategory,''))),'C')
    || setweight(to_tsvector('simple', unaccent(coalesce(m.description,''))),'D')
    || public.i18n_to_tsv(m.title_i18n,'A')
    || public.i18n_to_tsv(m.description_i18n,'D'),
    jsonb_strip_nulls(jsonb_build_object(
      'category',m.category,'subcategory',m.subcategory,'department',m.department,
      'subcategory_group',m.subcategory_group,'subcategory_fine',m.subcategory_fine,
      'sizes',CASE WHEN cardinality(m.sizes)>0 THEN to_jsonb(m.sizes) END,
      'colors',CASE WHEN cardinality(m.colors)>0 THEN to_jsonb(m.colors) END,
      'genre',CASE WHEN jsonb_typeof(m.attributes->'genre')='array' THEN m.attributes->'genre' END,
      'fit',CASE WHEN jsonb_typeof(m.attributes->'fit')='array' THEN m.attributes->'fit' END,
      'business_type',m.business_type,'merchant_domain',m.merchant_domain,
      'is_featured',m.featured,
      'tags',(SELECT to_jsonb(array_agg(DISTINCT t.slug))
              FROM public.tag_assignments_norm a
              JOIN public.unified_tags t ON t.id=a.tag_id
              WHERE a.entity_id=m.id AND a.entity_type='marketplace' AND t.slug IS NOT NULL))),
    NULL::geography, NULL::smallint, 'live', coalesce(m.featured,false),
    m.quality_score, m.deprecated_at, NULL::timestamptz, NULL::timestamptz,
    false, coalesce(m.price_usd,m.price), coalesce(m.price_usd,m.price),
    m.slug, coalesce(ia.optimized_url,ia.thumbnail_url,ia.url),
    NULL::text,NULL::text,NULL::text,now()
  FROM public.marketplace_listings m
  JOIN public.image_assets ia ON ia.id=m.overview_image_asset_id
  WHERE m.overview_eligible
    AND coalesce(m.content_rating,'sfw') IN ('sfw','suggestive')
    AND (p_id IS NULL OR m.id=p_id)
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    title=excluded.title,description=excluded.description,search_tsv=excluded.search_tsv,
    facets=excluded.facets,is_featured=excluded.is_featured,
    quality_score=excluded.quality_score,closed_at=excluded.closed_at,
    price_min=excluded.price_min,price_max=excluded.price_max,
    slug=excluded.slug,image_url=excluded.image_url,updated_at=now();

end;
$function$;

-- Behavioural check, rolled back: an eligible listing keeps its row and its
-- embedding through a reindex, and the row is rewritten (not left untouched).
do $verify$
declare
  v_id uuid;
  v_doc text;
  v_ctid tid;
  v_emb boolean;
  v_res jsonb;
begin
  select d.entity_id, d.doc_id, d.ctid, exists (select 1 from public.search_embeddings se where se.doc_id = d.doc_id)
    into v_id, v_doc, v_ctid, v_emb
    from public.search_documents d
    join public.marketplace_listings m on m.id = d.entity_id
    join public.image_assets ia on ia.id = m.overview_image_asset_id
   where d.entity_type = 'marketplace'
     and m.overview_eligible
     and coalesce(m.content_rating,'sfw') in ('sfw','suggestive')
   limit 1;
  if v_id is null then
    raise notice 'search_reindex_upsert_in_place: no marketplace document to check (fresh database)';
    return;
  end if;

  begin
    insert into public.search_reindex_queue (entity_type, entity_id) values ('marketplace', v_id);
    v_res := public.search_reindex_drain(400);

    if coalesce((v_res->>'skipped')::boolean, false)
       or exists (select 1 from public.search_reindex_queue where entity_type = 'marketplace' and entity_id = v_id) then
      raise notice 'search_reindex_upsert_in_place: drain busy or did not reach the probe row (%), check skipped', v_res;
    else
      if not exists (select 1 from public.search_documents where doc_id = v_doc) then
        raise exception 'search_reindex_upsert_in_place: reindex dropped a live marketplace document %', v_doc;
      end if;
      if exists (select 1 from public.search_documents where doc_id = v_doc and ctid = v_ctid) then
        raise exception 'search_reindex_upsert_in_place: reindex did not rewrite document %', v_doc;
      end if;
      if v_emb and not exists (select 1 from public.search_embeddings where doc_id = v_doc) then
        raise exception 'search_reindex_upsert_in_place: reindex dropped the embedding of %', v_doc;
      end if;
    end if;
    raise exception 'verify_rollback';
  exception when others then
    if sqlerrm <> 'verify_rollback' then raise; end if;
  end;
end
$verify$;
