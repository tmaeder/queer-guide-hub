-- 99991797806964_publish_catalogue_competition_links
--
-- Use existing public routes for matched competitions, public posts, and trips.

do $links$
declare
  definition text:=pg_get_functiondef('public.get_catalogue_knowledge_links(uuid,integer)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('public.get_catalogue_knowledge_links(uuid,integer)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  types_anchor constant text:=$old$'brand','podcast','place','cultural_variant','cms_page')$old$;
  result_anchor constant text:='select d.content_type,d.entity_id,d.title,d.slug,';
  join_anchor constant text:='    join api_private.catalogue_tag_vocabulary t on t.id=p_tag_id';
  guards_anchor constant text:=$old$      and (d.slug is not null or d.content_type in ('group','tour_departure'))$old$;
begin
  if strpos(code_definition,types_anchor)=0 or strpos(code_definition,result_anchor)=0
    or strpos(code_definition,join_anchor)=0 or strpos(code_definition,guards_anchor)=0
  then raise exception 'Public catalogue link definition changed'; end if;
  definition:=replace(definition,types_anchor,
    $new$'brand','podcast','place','cultural_variant','cms_page','competition','competition_edition','community_post','trip')$new$);
  definition:=replace(definition,result_anchor,$new$select d.content_type,d.entity_id,
      case when d.content_type='community_post'
        then coalesce(nullif(btrim(d.title),''),left(btrim(regexp_replace(d.body,'\s+',' ','g')),96))
        else d.title end as title,
      case when d.content_type in ('competition','competition_edition')
        then coalesce(nullif(category.metadata->>'slug',''),replace(category.value,'_','-'))||'/'||d.slug
        else d.slug end as slug,$new$);
  definition:=replace(definition,join_anchor,join_anchor||$new$
    left join public.competition_editions edition on d.content_type='competition_edition' and edition.id=d.entity_id
    left join public.competitions competition
      on competition.id=case when d.content_type='competition' then d.entity_id else edition.competition_id end
    left join public.taxonomy_terms category
      on category.taxonomy='competition_category' and category.value=competition.category and category.is_active$new$);
  definition:=replace(definition,guards_anchor,$new$      and (d.slug is not null or d.content_type in ('group','tour_departure','community_post','trip'))
      and (d.content_type not in ('competition','competition_edition') or category.value is not null)
      and (d.content_type<>'trip' or auth.uid() is not null)
      and (d.content_type<>'community_post' or exists (
        select 1 from public.community_posts p where p.id=d.entity_id and p.visibility='public'
          and coalesce(cardinality(p.labels),0)=0 and not public.is_blocked(p.user_id,auth.uid())
      ))$new$);
  execute definition;
end
$links$;

-- A timed programme can schedule a drag show immediately after another activity.
do $programme$
declare
  definition text:=pg_get_functiondef('api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  anchor constant text:=$old$sentence ~* ('\m(with|featuring|including)\M[^.!?]{0,55}\m(' || pattern || ')\M'))$old$;
begin
  if strpos(code_definition,anchor)=0 then raise exception 'Event programme context changed'; end if;
  execute replace(definition,anchor,$new$sentence ~* ('\m(with|featuring|including)\M[^.!?]{0,55}\m(' || pattern || ')\M')
      or (p_type='event' and p_slug='drag' and sentence ~*
        ('\mtakes place at[[:blank:]]+[0-9]{1,2}[:h][0-9]{2}\M[^.!?]{0,45}\mfollowed by\M[^.!?]{0,35}\m(' || pattern || ')\M')))$new$);
end
$programme$;
