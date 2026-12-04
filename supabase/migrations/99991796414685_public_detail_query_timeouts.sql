-- Fetch four recommendations in order and count station venues without wide rows.
set lock_timeout = '1s';
set statement_timeout = '15s';

create index if not exists marketplace_listings_public_recommendation_idx
  on public.marketplace_listings (department, lgbti_relevance_score desc nulls last, quality_score desc nulls last)
  where status = 'active' and overview_eligible and content_rating in ('sfw', 'suggestive');

create index if not exists venues_line_station_pool_idx
  on public.venues (city_id) include (category, safety_gated)
  where city_id is not null and duplicate_of_id is null and closed_at is null;

create or replace function api_private.related_by_tags(
  p_entity_type text, p_entity_id uuid, p_limit integer default 8
) returns jsonb
language sql stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
  with seed as (
    select array(select jsonb_array_elements_text(facets->'tags')) as tags
    from public.search_documents
    where entity_type = p_entity_type and entity_id = p_entity_id
      and jsonb_typeof(facets->'tags') = 'array'
    limit 1
  ), paged as materialized (
    select sd.entity_type, sd.entity_id, ov.cnt as overlap, sd.is_featured, sd.quality_score
    from public.search_documents sd
    cross join seed
    cross join lateral (
      select count(*) as cnt
      from jsonb_array_elements_text(sd.facets->'tags') x(v)
      where x.v = any(seed.tags)
    ) ov
    where seed.tags is not null and array_length(seed.tags,1) > 0
      and not (sd.entity_type = p_entity_type and sd.entity_id = p_entity_id)
      and jsonb_typeof(sd.facets->'tags') = 'array'
      and sd.facets->'tags' ?| seed.tags
      and sd.closed_at is null
      and sd.liveness_status is distinct from 'dead'
      and (sd.entity_type <> 'event' or sd.start_date is null
           or coalesce(sd.end_date, sd.start_date) >= now() - interval '1 day')
      and ov.cnt > 0
    order by overlap desc, sd.is_featured desc, sd.quality_score desc nulls last
    limit greatest(1, least(p_limit, 24))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'type', sd.entity_type, 'id', sd.entity_id, 'title', sd.title, 'slug', sd.slug,
    'city', sd.city, 'country', sd.country, 'image_url', sd.image_url,
    'tags', sd.facets->'tags', 'overlap', p.overlap
  ) order by p.overlap desc, p.is_featured desc, p.quality_score desc nulls last), '[]'::jsonb)
  from paged p
  join public.search_documents sd on sd.entity_type = p.entity_type and sd.entity_id = p.entity_id;
$function$;

reset statement_timeout;
reset lock_timeout;
