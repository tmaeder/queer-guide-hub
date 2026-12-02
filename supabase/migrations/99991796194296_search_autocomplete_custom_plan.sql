-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991796194296 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Parameter-specific planning keeps short-prefix lookups on the selective GiST path.
CREATE OR REPLACE FUNCTION api_private.search_autocomplete(p_prefix text, p_content_types text[] DEFAULT NULL::text[], p_limit integer DEFAULT 8, p_now timestamp with time zone DEFAULT now(), p_include_gated boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare result jsonb;
begin
  execute $query$

  with cand as (
    select entity_id, entity_type, title, city, country, slug, image_url,
      (title ilike $1||'%') as is_prefix,
      similarity(title, $1) as sim,
      is_featured as featured,
      (is_featured and entity_type in ('city','country','queer_village')) as place_featured,
      case when is_featured and entity_type = 'city' then (select count(*) from public.search_documents v where v.entity_type = 'venue' and lower(v.city) = lower(search_documents.title)) end as place_content,
      quality_score,
      case entity_type when 'city' then 1 when 'country' then 2 when 'queer_village' then 3
        when 'venue' then 4 when 'event' then 5 when 'personality' then 6 when 'tag' then 7
        when 'group' then 8 when 'organization' then 9 when 'marketplace' then 10
        when 'news' then 11 else 12 end as type_rank
    from public.search_documents
    where ($2 is null or entity_type = any($2))
      and ($5 or not safety_gated)
      and title is not null and length(btrim($1)) >= 2
      and (title ilike $1||'%' or title % $1)
      and coalesce(liveness_status,'') not in ('dead','cancelled','dead_link') and closed_at is null
      and (entity_type <> 'event' or start_date is null or coalesce(end_date,start_date) >= $4 - interval '1 day')),
  dedup as (
    select distinct on (lower(title), lower(coalesce(city,'')), lower(coalesce(country,''))) *
    from cand
    order by lower(title), lower(coalesce(city,'')), lower(coalesce(country,'')),
             featured desc, type_rank, quality_score desc nulls last),
  ranked as (
    select *, row_number() over (partition by entity_type
      order by is_prefix desc, place_featured desc, place_content desc nulls last, sim desc, featured desc, quality_score desc nulls last, title) as rn
    from dedup),
  top as (
    select * from ranked where rn <= 3
    order by is_prefix desc, place_featured desc, place_content desc nulls last, sim desc, featured desc, type_rank, quality_score desc nulls last, title
    limit greatest($3, 0))
  select coalesce(jsonb_agg(jsonb_build_object(
      'objectID', z.entity_id, 'type', z.entity_type, 'title', z.title, 'city', z.city,
      'country', z.country, 'slug', z.slug, 'imageUrl', z.image_url,
      'optimizedUrl', img.optimized_url, 'thumbnailUrl', img.thumbnail_url)
    order by z.is_prefix desc, z.place_featured desc, z.place_content desc nulls last, z.sim desc, z.featured desc, z.type_rank,
             z.quality_score desc nulls last, z.title), '[]'::jsonb)
  from top z
  left join lateral (
    select ia.optimized_url, ia.thumbnail_url
    from public.image_asset_links l join public.image_assets ia on ia.id = l.asset_id
    where l.entity_id = z.entity_id
      and l.entity_type = case z.entity_type when 'news' then 'news_article' when 'marketplace' then 'marketplace_listing' else z.entity_type end
      and ia.status = 'active' and ia.optimization_status in ('optimized','cdn_optimized')
    order by (l.role = 'cover') desc, l.sort_order nulls last
    limit 1) img on true;

$query$ into result using p_prefix, p_content_types, p_limit, p_now, p_include_gated;
  return result;
end;
$function$;
