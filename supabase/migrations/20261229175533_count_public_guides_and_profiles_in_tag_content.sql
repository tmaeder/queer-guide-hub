CREATE OR REPLACE FUNCTION api_guard.tag_usage_summary_rows()
 RETURNS TABLE(id uuid, name text, slug text, category text, usage_count integer, event_count bigint, venue_count bigint, marketplace_count bigint, content_count bigint, news_count bigint, post_count bigint, group_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'api_cache'
AS $function$
  -- Include only publicly accessible editorial pages in the content total.
  select s.id, s.name, s.slug, s.category, s.usage_count,
         s.event_count, s.venue_count, s.marketplace_count,
         s.content_count + coalesce(e.items, 0) as content_count,
         s.news_count, s.post_count, s.group_count
  from api_cache.tag_usage_summary s
  left join (
    select a.tag_id, count(*) as items
    from public.unified_tag_assignments a
    join (
      select id, 'guide' as kind from public.guides
      where status = 'published' and safety_gated is false
      union all
      select id, 'personality' from public.personalities where visibility = 'public'
    ) p on p.kind = a.entity_type and p.id = a.entity_id
    where a.entity_type in ('guide', 'personality')
    group by a.tag_id
  ) e on e.tag_id = s.id;
$function$;
