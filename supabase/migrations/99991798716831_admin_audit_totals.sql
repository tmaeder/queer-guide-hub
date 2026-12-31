-- Aggregate before the Data API applies its response row limit.
create or replace function public.admin_media_storage_summary()
returns jsonb language sql stable security invoker set search_path = ''
as $media$
  with breakdown as (
    select source_type, bucket_name, lower(coalesce(nullif(format,''),'unknown')) as format,
      grouping(source_type) as by_format, count(*) as count,
      coalesce(sum(file_size),0) as total_bytes,
      count(*) filter (where optimization_status in ('optimized','cdn_optimized')) as optimized_count
    from public.admin_media_unified
    where (select public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]))
    group by grouping sets ((source_type,bucket_name),(lower(coalesce(nullif(format,''),'unknown'))))
  )
  select jsonb_build_object(
    'totalFiles',coalesce(sum(count) filter (where by_format=0),0),
    'totalBytes',coalesce(sum(total_bytes) filter (where by_format=0),0),
    'totalOptimized',coalesce(sum(optimized_count) filter (where by_format=0),0),
    'buckets',coalesce(jsonb_agg(to_jsonb(b) order by count desc) filter (where by_format=0),'[]'),
    'formats',coalesce(jsonb_agg(to_jsonb(b) order by count desc) filter (where by_format=1),'[]')
  ) from breakdown b;
$media$;
revoke all on function public.admin_media_storage_summary() from public, anon;
grant execute on function public.admin_media_storage_summary() to authenticated;

-- A deleted record may still have a visibility score. Skip it before limiting the list.
create or replace function public.search_visibility_worst(p_entity_type text default null, p_limit integer default 50)
returns table(entity_type text, entity_id uuid, title text, score numeric, computed_at timestamptz, suggestions text[])
language sql stable security invoker set search_path = ''
as $worst$
  select s.entity_type, s.entity_id,
    coalesce(nullif(trim(coalesce(v.name,e.title,n.title,m.title,p.name,c.name,k.name)),''),s.entity_type || ' · ' || s.entity_id::text),
    s.score, s.computed_at, s.suggestions
  from public.search_visibility_scores s
  left join public.venues v on s.entity_type='venue' and v.id=s.entity_id
  left join public.events e on s.entity_type='event' and e.id=s.entity_id
  left join public.news_articles n on s.entity_type='news_article' and n.id=s.entity_id
  left join public.marketplace_listings m on s.entity_type='marketplace_listing' and m.id=s.entity_id
  left join public.personalities p on s.entity_type='personality' and p.id=s.entity_id
  left join public.cities c on s.entity_type='city' and c.id=s.entity_id
  left join public.countries k on s.entity_type='country' and k.id=s.entity_id
  where (p_entity_type is null or s.entity_type=p_entity_type)
    and coalesce(v.id,e.id,n.id,m.id,p.id,c.id,k.id) is not null
  order by s.score asc, s.computed_at desc
  limit greatest(p_limit,1);
$worst$;
revoke all on function public.search_visibility_worst(text,integer) from public, anon, authenticated;
grant execute on function public.search_visibility_worst(text,integer) to service_role;

-- Match parseFlyerLink even when a custom slug replaces the flyer prefix.
do $nav$
declare
  src text := regexp_replace(pg_get_functiondef('api_private.compute_admin_navigation_counts()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  old_filter text := $old$slug like 'flyer-%'$old$;
  new_filter text := $new$nullif(slug,'') is not null and target ~ '[?&]utm_campaign=flyer-(main|events|venues|help|pride|rights|travel|shop)-(de|en)(&|#|$)'$new$;
begin
  if position(new_filter in src)=0 then
    if position(old_filter in src)=0 then raise exception 'Flyer count predicate missing'; end if;
    execute replace(src,old_filter,new_filter);
  end if;
end;
$nav$;
select api_private.refresh_admin_navigation_counts();
