-- Apply maker lifecycle after both direct-slug and historical-alias resolution.
-- Draft browsing and the existing editorial/ownership/portrait gates remain intact.
set local lock_timeout = '5s';
set local statement_timeout = '15s';

create or replace function api_private.get_marketplace_brand(p_slug text)
 returns table(slug text, display_name text, brand_key text, product_count integer, website text, logo_url text, logo_on_ink boolean, story text, ownership_tags text[], is_approved boolean, logo_credit jsonb)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with target as (
    select b.* from marketplace_brands b where b.slug=p_slug
    union all
    select b.* from marketplace_brand_slug_redirects r
      join marketplace_brands b on b.id=r.brand_id
    where r.old_slug=p_slug and not exists(select 1 from marketplace_brands x where x.slug=p_slug)
    limit 1
  )
  select t.slug,t.display_name,t.brand_key,t.product_count,t.website,t.logo_url,
    coalesce(t.logo_on_ink,false),
    case when t.publication_status='published' then t.story end,
    case when t.ownership_review_status='verified' then t.ownership_tags else '{}'::text[] end,
    t.publication_status='published',
    case when t.publication_status='published'
      and t.profile_resolution->'portrait_credit'->>'image_url' in (t.logo_url, t.logo_origin_url)
    then jsonb_build_object(
      'attribution',t.profile_resolution->'portrait_credit'->>'attribution',
      'license',t.profile_resolution->'portrait_credit'->>'license',
      'source_url',t.profile_resolution->'portrait_credit'->>'source_url',
      'license_url',t.profile_resolution->'portrait_credit'->>'license_url'
    ) end
  from target t
  where t.publication_status in ('published','draft');
$function$;
