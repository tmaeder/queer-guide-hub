-- Expose every current catalogue link through the same visibility rules as the preview.
create function api_private.catalogue_detail_types()
returns text[] language sql immutable parallel safe set search_path='' as $fn$
  select array['event','milestone','guide','cultural_node','festival','hotel','landmark',
    'tag','city','country','news_story','observance','tour_departure','marketplace_collection',
    'venue','organization','personality','marketplace','news','group','queer_village',
    'brand','podcast','place','cultural_variant','cms_page','competition','competition_edition',
    'community_post','trip']
$fn$;

create function api_private.catalogue_knowledge_link_destination(
  p_tag_id uuid,p_content_type text,p_entity_id uuid,p_copy_hash text
)
returns table(title text,slug text) language sql stable as $fn$
  select case when d.content_type='community_post'
      then coalesce(nullif(btrim(d.title),''),left(btrim(regexp_replace(d.body,'\s+',' ','g')),96))
      else d.title end,
    case when d.content_type in ('competition','competition_edition')
      then coalesce(nullif(category.metadata->>'slug',''),replace(category.value,'_','-'))||'/'||d.slug
      else d.slug end
  from (
    select * from api_private.catalogue_tag_documents d
    where d.content_type=p_content_type and d.entity_id=p_entity_id
    offset 0
  ) d
  join api_private.catalogue_tag_vocabulary t on t.id=p_tag_id
  left join public.competition_editions edition on d.content_type='competition_edition' and edition.id=d.entity_id
  left join public.competitions competition
    on competition.id=case when d.content_type='competition' then d.entity_id else edition.competition_id end
  left join public.taxonomy_terms category on category.taxonomy='competition_category'
    and category.value=competition.category and category.is_active
  where (not t.is_adult and not t.is_sensitive or auth.uid() is not null)
    and (d.slug is not null or d.content_type in ('group','tour_departure','community_post','trip'))
    and (d.content_type not in ('competition','competition_edition') or category.value is not null)
    and (d.content_type<>'trip' or auth.uid() is not null)
    and (d.content_type<>'community_post' or exists (
      select 1 from public.community_posts p where p.id=d.entity_id and p.visibility='public'
        and coalesce(cardinality(p.labels),0)=0 and not public.is_blocked(p.user_id,auth.uid())
    ))
    and p_copy_hash=api_private.catalogue_tag_hash(d.title,d.body,d.labels)
    and not exists (
      select 1 from public.tag_suggestions s where s.entity_id=d.entity_id and s.tag_id=p_tag_id
        and s.status in ('rejected','superseded')
        and s.entity_type in (d.content_type,d.content_type||'s',
          case d.content_type when 'marketplace' then 'marketplace_listing' when 'group' then 'community_group' end)
    )
$fn$;

revoke all on function api_private.catalogue_detail_types(),
  api_private.catalogue_knowledge_link_destination(uuid,text,uuid,text) from public,anon,authenticated;

create or replace function public.get_catalogue_knowledge_links(p_tag_id uuid,p_limit integer default 30)
returns table(content_type text,entity_id uuid,title text,slug text)
language sql stable security definer set search_path='' set jit='off' set statement_timeout='8s' as $fn$
  with stored as materialized (
    select c.content_type,c.entity_id,c.copy_hash,
      row_number() over(partition by c.content_type order by c.entity_id) as type_rank
    from api_private.catalogue_tag_checks c
    where cardinality(c.linked_tags)>0 and c.linked_tags @> array[p_tag_id]
      and c.content_type=any(api_private.catalogue_detail_types())
  ), links as (
    select c.content_type,c.entity_id,d.title,d.slug,
      row_number() over(partition by c.content_type order by d.title,c.entity_id) as type_rank
    from stored c
    cross join lateral api_private.catalogue_knowledge_link_destination(p_tag_id,c.content_type,c.entity_id,c.copy_hash) d
    where c.type_rank<=least(100,greatest(1,coalesce(p_limit,30)))
  )
  select l.content_type,l.entity_id,l.title,l.slug from links l
  order by l.type_rank,l.content_type,l.title,l.entity_id
  limit least(100,greatest(1,coalesce(p_limit,30)))
$fn$;

create function public.get_catalogue_knowledge_link_page(
  p_tag_id uuid,p_after_type text default null,p_after_id uuid default null,p_limit integer default 25
)
returns table(content_type text,entity_id uuid,title text,slug text)
language sql stable security definer set search_path='' set jit='off' set statement_timeout='8s' as $fn$
  select c.content_type,c.entity_id,d.title,d.slug
  from api_private.catalogue_tag_vocabulary tag
  join api_private.catalogue_tag_checks c on c.linked_tags @> array[tag.id]
  cross join lateral api_private.catalogue_knowledge_link_destination(p_tag_id,c.content_type,c.entity_id,c.copy_hash) d
  where tag.id=p_tag_id and (not tag.is_adult and not tag.is_sensitive or auth.uid() is not null)
    and cardinality(c.linked_tags)>0
    and c.content_type=any(api_private.catalogue_detail_types())
    and ((p_after_type is null and p_after_id is null)
      or (c.content_type,c.entity_id)>(p_after_type,p_after_id))
  order by c.content_type,c.entity_id
  limit least(50,greatest(1,coalesce(p_limit,25)))
$fn$;

revoke all on function public.get_catalogue_knowledge_link_page(uuid,text,uuid,integer) from public;
grant execute on function public.get_catalogue_knowledge_link_page(uuid,text,uuid,integer) to anon,authenticated,service_role;
