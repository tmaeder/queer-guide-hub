set local lock_timeout = '1s';
set local statement_timeout = '15s';

-- Count each caller-visible tag assignment once; hydrate full venue rows only after pagination.
CREATE OR REPLACE FUNCTION public.get_category_tree(p_parent_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  result JSONB;
BEGIN
  WITH visible_active_assignments AS MATERIALIZED (
    SELECT tca.category_id, ut.id AS tag_id
    FROM tag_category_assignments tca
    JOIN unified_tags ut ON ut.id = tca.tag_id AND ut.status = 'active'
  ),
  parent_category_map AS (
    SELECT pc.id AS parent_id, pc.id AS category_id
    FROM tag_categories pc WHERE pc.level = 0
    UNION
    SELECT pc.id, cc.id
    FROM tag_categories pc
    JOIN tag_categories cc ON cc.parent_id = pc.id
    WHERE pc.level = 0
  ),
  cat_tag_counts AS (
    SELECT category_id, count(DISTINCT tag_id) AS cnt
    FROM visible_active_assignments GROUP BY category_id
  ),
  parent_total_counts AS (
    SELECT pcm.parent_id, count(DISTINCT va.tag_id) AS total_cnt
    FROM parent_category_map pcm
    LEFT JOIN visible_active_assignments va ON va.category_id = pcm.category_id
    GROUP BY pcm.parent_id
  ),
  children_json AS (
    SELECT cc.parent_id,
           jsonb_agg(
             jsonb_build_object(
               'id', cc.id,
               'name', cc.name,
               'slug', cc.slug,
               'level', cc.level,
               'sort_order', cc.sort_order,
               'description', cc.description,
               'color', cc.color,
               'parent_id', cc.parent_id,
               'tag_count', COALESCE(ctc.cnt, 0)
             ) ORDER BY cc.sort_order
           ) AS kids
    FROM tag_categories cc
    LEFT JOIN cat_tag_counts ctc ON ctc.category_id = cc.id
    WHERE cc.parent_id IS NOT NULL
    GROUP BY cc.parent_id
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', pc.id,
      'name', pc.name,
      'slug', pc.slug,
      'level', pc.level,
      'sort_order', pc.sort_order,
      'description', pc.description,
      'color', pc.color,
      'tag_count', COALESCE(ctc.cnt, 0),
      'total_tag_count', COALESCE(ptc.total_cnt, 0),
      'children', COALESCE(cj.kids, '[]'::jsonb)
    ) ORDER BY pc.sort_order
  )
  INTO result
  FROM tag_categories pc
  LEFT JOIN cat_tag_counts ctc ON ctc.category_id = pc.id
  LEFT JOIN parent_total_counts ptc ON ptc.parent_id = pc.id
  LEFT JOIN children_json cj ON cj.parent_id = pc.id
  WHERE pc.level = 0
    AND (p_parent_id IS NULL OR pc.id = p_parent_id);

  RETURN COALESCE(result, '[]'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION api_private.rpc_venues_ranked(p_user_id uuid DEFAULT NULL::uuid, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL::numeric, p_filters jsonb DEFAULT '{}'::jsonb, p_sort text DEFAULT 'relevance'::text, p_limit integer DEFAULT 24, p_offset integer DEFAULT 0)
 RETURNS TABLE(venue jsonb, score numeric, distance_m numeric, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_prefs_categories text[] := coalesce(
    (select array(select jsonb_array_elements_text(discovery_profile -> 'categories'))
       from public.profiles where user_id = p_user_id), array[]::text[]);
  v_prefs_tags text[] := coalesce(
    (select array(select jsonb_array_elements_text(discovery_profile -> 'tags'))
       from public.profiles where user_id = p_user_id), array[]::text[]);
  v_prefs_groups text[] := coalesce(
    (select array(select jsonb_array_elements_text(discovery_profile -> 'target_groups'))
       from public.profiles where user_id = p_user_id), array[]::text[]);
  v_behavior_cats text[] := case when p_user_id is null then array[]::text[] else coalesce(
    (select array_agg(category) from (
       select v.category, count(*) as n
       from public.venue_checkins c join public.venues v on v.id = c.venue_id
       where c.user_id = p_user_id and v.category is not null
       group by v.category having count(*) >= 3
     ) t), array[]::text[]) end;

  v_q text := nullif(p_filters->>'search', '');
  v_category text := nullif(p_filters->>'category', '');
  v_city text := nullif(p_filters->>'city', '');
  v_city_id uuid := nullif(p_filters->>'cityId', '')::uuid;
  v_country_id uuid := nullif(p_filters->>'countryId', '')::uuid;
  v_radius_km numeric := nullif(p_filters->>'radiusKm', '')::numeric;
  v_price int := nullif(p_filters->>'priceLevel', '')::int;
  v_tags text[] := coalesce(array(select jsonb_array_elements_text(p_filters -> 'tags')), array[]::text[]);
  v_amenities text[] := coalesce(array(select jsonb_array_elements_text(p_filters -> 'amenities')), array[]::text[]);
  v_services text[] := coalesce(array(select jsonb_array_elements_text(p_filters -> 'services')), array[]::text[]);
  v_access text[] := coalesce(array(select jsonb_array_elements_text(p_filters -> 'accessibility')), array[]::text[]);
  v_groups text[] := coalesce(array(select jsonb_array_elements_text(p_filters -> 'groups')), array[]::text[]);

  v_w_distance numeric := case when p_user_id is null then 0.55 else 0.35 end;
  v_w_interest numeric := case when p_user_id is null then 0.0 else 0.25 end;
  v_w_behavior numeric := case when p_user_id is null then 0.0 else 0.15 end;
  v_w_quality numeric := case when p_user_id is null then 0.30 else 0.15 end;
  v_w_recency numeric := 0.10;
  v_show_gated boolean := (select auth.uid()) is not null;
  v_total bigint;
begin
  select count(*) into v_total
  from public.venues v
  where v.data_source is distinct from 'refuge-restrooms'
    and v.duplicate_of_id is null
    and v.closed_at is null
    and (v_show_gated or v.safety_gated is not true)
    and (v_q is null or v.name ilike '%' || v_q || '%'
         or coalesce(v.description, '') ilike '%' || v_q || '%'
         or coalesce(v.address, '') ilike '%' || v_q || '%')
    and (v_category is null or v.category = v_category)
    and (
      (v_city_id is not null and (
        v.city_id = v_city_id
        or (v.city_id is null and v_city is not null and v_country_id is not null
            and v.country_id = v_country_id
            and public.immutable_unaccent(lower(btrim(v.city)))
                = public.immutable_unaccent(lower(btrim(v_city))))
      ))
      or (v_city_id is null and (v_city is null or v.city ilike '%' || v_city || '%')
          and (v_country_id is null or v.country_id = v_country_id))
    )
    and (array_length(v_tags, 1) is null or v.tags && v_tags)
    and (array_length(v_amenities, 1) is null or v.amenities && v_amenities)
    and (array_length(v_services, 1) is null or v.services && v_services)
    and (array_length(v_access, 1) is null or v.accessibility_attributes && v_access)
    and (array_length(v_groups, 1) is null or v.target_groups && v_groups)
    and (v_price is null or v.price_range = v_price);

  return query
  with base as (
    select v.id, v.name, v.category, v.city, v.created_at,
      v.is_featured, v.verified, v.tags, v.target_groups,
      (case when p_lat is not null and p_lng is not null
                  and v.latitude is not null and v.longitude is not null then
        6371000 * 2 * asin(sqrt(
          power(sin(radians((v.latitude - p_lat) / 2)), 2) +
          cos(radians(p_lat)) * cos(radians(v.latitude)) *
          power(sin(radians((v.longitude - p_lng) / 2)), 2)
        )) else null end)::numeric as dist_m
    from public.venues v
    where v.data_source is distinct from 'refuge-restrooms'
      and v.duplicate_of_id is null
      and v.closed_at is null
      and (v_show_gated or v.safety_gated is not true)
      and (v_q is null or v.name ilike '%' || v_q || '%'
           or coalesce(v.description, '') ilike '%' || v_q || '%'
           or coalesce(v.address, '') ilike '%' || v_q || '%')
      and (v_category is null or v.category = v_category)
      and (
        (v_city_id is not null and (
          v.city_id = v_city_id
          or (v.city_id is null and v_city is not null and v_country_id is not null
              and v.country_id = v_country_id
              and public.immutable_unaccent(lower(btrim(v.city)))
                  = public.immutable_unaccent(lower(btrim(v_city))))
        ))
        or (v_city_id is null and (v_city is null or v.city ilike '%' || v_city || '%')
            and (v_country_id is null or v.country_id = v_country_id))
      )
      and (array_length(v_tags, 1) is null or v.tags && v_tags)
      and (array_length(v_amenities, 1) is null or v.amenities && v_amenities)
      and (array_length(v_services, 1) is null or v.services && v_services)
      and (array_length(v_access, 1) is null or v.accessibility_attributes && v_access)
      and (array_length(v_groups, 1) is null or v.target_groups && v_groups)
      and (v_price is null or v.price_range = v_price)
  ), filtered as (
    select b.* from base b
    where v_radius_km is null or b.dist_m is null or b.dist_m <= v_radius_km * 1000
  ), scored as (
    select f.*,
      (case when f.dist_m is null then 0.3 else exp(-power(f.dist_m / 30000.0, 2)) end)::numeric as s_distance,
      (case when p_user_id is null then 0::numeric else least(1.0::numeric,
        (case when array_length(v_prefs_categories, 1) > 0 and f.category = any(v_prefs_categories) then 0.5 else 0 end)::numeric +
        (case when array_length(v_prefs_tags, 1) > 0 and f.tags && v_prefs_tags then 0.3 else 0 end)::numeric +
        (case when array_length(v_prefs_groups, 1) > 0 and f.target_groups && v_prefs_groups then 0.2 else 0 end)::numeric
      ) end) as s_interest,
      (case when p_user_id is null then 0.0 when array_length(v_behavior_cats, 1) > 0 and f.category = any(v_behavior_cats) then 1.0 else 0.0 end)::numeric as s_behavior,
      least(1.0::numeric,
        (case when f.is_featured then 0.5 else 0 end)::numeric +
        (case when f.verified then 0.3 else 0 end)::numeric + 0.2::numeric
      ) as s_quality,
      greatest(0.0::numeric, 1.0::numeric -
        (ln(greatest(1, extract(day from (now() - f.created_at))::int)) / ln(365))::numeric
      ) as s_recency
    from filtered f
  ), ranked as (
    select s.*,
      (v_w_distance * s.s_distance + v_w_interest * s.s_interest +
       v_w_behavior * s.s_behavior + v_w_quality * s.s_quality +
       v_w_recency * s.s_recency)::numeric as relevance
    from scored s
  ), paged AS MATERIALIZED (
    SELECT r.id,
      case when p_sort = 'name' then r.name end as sort_name,
      case when p_sort = 'category' then r.category end as sort_category,
      case when p_sort = 'city' then r.city end as sort_city,
      case when p_sort = 'created_at' then r.created_at end as sort_created_at,
      case when p_sort = 'featured' then r.is_featured::int end as sort_featured,
      r.relevance, r.dist_m
    FROM ranked r
  order by
    case when p_sort = 'name' then r.name end asc nulls last,
    case when p_sort = 'category' then r.category end asc nulls last,
    case when p_sort = 'city' then r.city end asc nulls last,
    case when p_sort = 'created_at' then r.created_at end desc nulls last,
    case when p_sort = 'featured' then r.is_featured::int end desc,
    case when p_sort = 'nearest' then r.dist_m end asc nulls last,
    case when p_sort = 'relevance' then r.relevance end desc nulls last,
    r.relevance desc nulls last, r.id asc
    LIMIT p_limit OFFSET p_offset
  )
  SELECT to_jsonb(v), p.relevance, p.dist_m, v_total
  FROM paged p JOIN public.venues v ON v.id = p.id
  order by
    case when p_sort = 'name' then p.sort_name end asc nulls last,
    case when p_sort = 'category' then p.sort_category end asc nulls last,
    case when p_sort = 'city' then p.sort_city end asc nulls last,
    case when p_sort = 'created_at' then p.sort_created_at end desc nulls last,
    case when p_sort = 'featured' then p.sort_featured::int end desc,
    case when p_sort = 'nearest' then p.dist_m end asc nulls last,
    case when p_sort = 'relevance' then p.relevance end desc nulls last,
    p.relevance desc nulls last, p.id asc
;
end
$function$;

-- Cover the exact public count and retain featured/date ordering for ongoing events.
create index if not exists events_public_upcoming_browse_idx
  on public.events (is_featured desc, start_date asc)
  include (end_date, safety_gated)
  where status = 'active' and duplicate_of_id is null
    and series_next and parent_event_id is null;

-- Compact ranking inputs also cover the public catalog count; gating remains caller-dependent.
create index if not exists venues_public_rank_inputs_idx
  on public.venues (id)
  include (created_at, is_featured, verified, safety_gated)
  where duplicate_of_id is null and closed_at is null
    and data_source is distinct from 'refuge-restrooms';

-- Tag facets repeatedly select this small active taxonomy from the full tag catalog.
create index if not exists unified_tags_marketplace_facets_idx
  on public.unified_tags (id) include (slug, name)
  where status = 'active' and slug ~ '^(mat|occ|vibe|color|size|genre|fit)-';
