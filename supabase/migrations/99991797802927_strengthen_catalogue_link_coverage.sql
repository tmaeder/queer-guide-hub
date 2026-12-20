-- 99991797802927_strengthen_catalogue_link_coverage
--
-- Recognize editorial headlines with subtitles and promptly scan changed copy.

alter table api_private.catalogue_tag_checks add column rules_version smallint not null default 1;

-- Share the evidence rules between the archive sweep and targeted refreshes.
create function api_private.catalogue_tag_headline_terms(p_type text,p_title text)
returns text[]
language sql immutable parallel safe set search_path='' as $fn$
  select case when p_type in ('cms_page','cms_content','cultural_node','event','guide',
    'milestone','news','news_story','observance','topic_cluster','topic_hub','knowledge_entry')
  then array[
    api_private.catalogue_tag_normalize(p_title),
    api_private.catalogue_tag_normalize(
      (regexp_match(p_title,'^([^:\r\n]+?)(?::|[[:blank:]]+[-–—][[:blank:]]+)[[:space:]]*[^[:space:]]'))[1])
  ] else '{}'::text[] end
$fn$;

do $patch$
declare
  definition text:=pg_get_functiondef('api_private.check_catalogue_tags(text,integer,boolean)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('api_private.check_catalogue_tags(text,integer,boolean)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  before_page constant text:=$old$
      coalesce(progress.cursor,'00000000-0000-0000-0000-000000000000'::uuid),batch_limit)
$old$;
  after_page constant text:=$new$
      coalesce(progress.cursor,'00000000-0000-0000-0000-000000000000'::uuid),batch_limit)
    where p_entity_ids is null
    union all
    select d.*
    from (select distinct requested.id from unnest(p_entity_ids) requested(id)) ids
    cross join lateral (
      select * from api_private.catalogue_tag_documents doc
      where doc.content_type=progress.content_type and doc.entity_id=ids.id
      offset 0
    ) d
$new$;
  title_anchor constant text:='      api_private.catalogue_tag_normalize(d.title) as heading,';
  heading_anchor constant text:='    select s.entity_id,s.heading,';
  evidence_anchor constant text:='      and (s.heading in (v.term,';
  type_anchor constant text:='and progress.content_type in (''cms_page'',''cultural_node'',''event'',''guide'',''milestone'',''news'',''news_story'',''topic_hub'')';
  cursor_anchor constant text:='  if not p_dry_run then';
begin
  if strpos(code_definition,before_page)=0 or strpos(code_definition,title_anchor)=0
    or strpos(code_definition,heading_anchor)=0 or strpos(code_definition,evidence_anchor)=0
    or strpos(code_definition,type_anchor)=0 or strpos(code_definition,cursor_anchor)=0
  then raise exception 'Catalogue scanner definition changed'; end if;

  definition:=replace(definition,
    'FUNCTION api_private.check_catalogue_tags(',
    'FUNCTION api_private.check_catalogue_tag_batch(p_entity_ids uuid[], ');
  definition:=replace(definition,before_page,after_page);
  definition:=replace(definition,title_anchor,title_anchor||
    E'\n      api_private.catalogue_tag_headline_terms(d.content_type,d.title) as headline_terms,');
  definition:=replace(definition,heading_anchor,'    select s.entity_id,s.heading,s.headline_terms,');
  definition:=replace(definition,evidence_anchor,
    '      and (v.term=any(s.headline_terms) or s.heading in (');
  definition:=replace(definition,type_anchor,'and cardinality(s.headline_terms)>0');
  definition:=replace(definition,cursor_anchor,'  if not p_dry_run and p_entity_ids is null then');
  definition:=replace(definition,'  with page as materialized (',$guard$
  if p_entity_ids is not null and (p_type is null or cardinality(p_entity_ids)>batch_limit) then
    raise exception 'Invalid targeted catalogue check';
  end if;
  with page as materialized ($guard$);
  definition:=replace(definition,'    where (catalogue_tag_checks.copy_hash,',
    '    where p_entity_ids is not null or catalogue_tag_checks.rules_version<>2 or (catalogue_tag_checks.copy_hash,');
  definition:=replace(definition,
    'insert into api_private.catalogue_tag_checks(content_type,entity_id,copy_hash,candidates,linked_tags)',
    'insert into api_private.catalogue_tag_checks(content_type,entity_id,copy_hash,candidates,linked_tags,rules_version)');
  definition:=replace(definition,
    'select progress.content_type,r.entity_id,r.copy_hash,r.candidates,r.linked_tags',
    'select progress.content_type,r.entity_id,r.copy_hash,r.candidates,r.linked_tags,2');
  definition:=replace(definition,'linked_tags=excluded.linked_tags',
    'linked_tags=excluded.linked_tags,rules_version=excluded.rules_version');
  execute definition;
end
$patch$;

revoke all on function api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean),
  api_private.catalogue_tag_headline_terms(text,text) from public,anon,authenticated;

create or replace function api_private.check_catalogue_tags(
  p_type text default null,p_batch integer default 500,p_dry_run boolean default true)
returns jsonb language sql set search_path='' as $fn$
  select api_private.check_catalogue_tag_batch(null,p_type,p_batch,p_dry_run)
$fn$;

create table api_private.catalogue_tag_pending_documents (
  content_type text not null,
  entity_id uuid not null,
  due_at timestamptz not null,
  primary key(content_type,entity_id)
);

create index catalogue_tag_pending_due on api_private.catalogue_tag_pending_documents(due_at);

revoke all on api_private.catalogue_tag_pending_documents from public,anon,authenticated;

-- Poll indexed publication and edit times. The archive sweep still covers
-- every format and also catches older transactions or imported timestamps.
create function api_private.enqueue_recent_catalogue_tag_documents()
returns void language sql set search_path='' as $fn$
  with recent as (
    select 'event'::text as content_type,e.id as entity_id,e.updated_at as changed_at
    from public.events e
    where e.updated_at>=now()-interval '1 hour'
      and e.is_public and not e.safety_gated and e.duplicate_of_id is null
      and e.review_status in ('approved','auto') and e.status in ('active','unconfirmed','completed')
    union all
    select 'news',n.id,n.updated_at from public.news_articles n
    where n.updated_at>=now()-interval '1 hour' and n.published_at<=now()
      and n.archived_at is null and n.duplicate_of_id is null
    union all
    select 'news',n.id,n.published_at from public.news_articles n
    where n.published_at between now()-interval '1 hour' and now()
      and n.archived_at is null and n.duplicate_of_id is null
    union all
    select 'guide',g.id,g.updated_at from public.guides g
    where g.updated_at>=now()-interval '1 hour' and g.status='published' and not g.safety_gated
    union all
    select 'cms_page',p.id,p.updated_at from public.cms_pages p
    where p.updated_at>=now()-interval '1 hour' and p.workflow_state='published' and p.visibility_level='public'
  )
  insert into api_private.catalogue_tag_pending_documents as pending(content_type,entity_id,due_at)
  select r.content_type,r.entity_id,max(r.changed_at)
  from recent r left join api_private.catalogue_tag_checks c
    on c.content_type=r.content_type and c.entity_id=r.entity_id
  where c.entity_id is null or c.checked_at<r.changed_at
  group by r.content_type,r.entity_id
  on conflict(content_type,entity_id) do update set due_at=excluded.due_at
  where pending.due_at<excluded.due_at
$fn$;

revoke all on function api_private.enqueue_recent_catalogue_tag_documents() from public,anon,authenticated;

create function api_private.check_pending_catalogue_tags()
returns jsonb language plpgsql set search_path='' as $fn$
declare
  kind text;
  ids uuid[];
  due_times timestamptz[];
  result jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('catalogue_knowledge_tag_recent',0)) then
    return jsonb_build_object('skipped','already_running');
  end if;
  perform api_private.enqueue_recent_catalogue_tag_documents();
  select p.content_type into kind from api_private.catalogue_tag_pending_documents p
    where p.due_at<=clock_timestamp() order by p.due_at limit 1;
  if not found then return jsonb_build_object('skipped','caught_up'); end if;

  select array_agg(queued.entity_id order by queued.entity_id),
         array_agg(queued.due_at order by queued.entity_id)
    into ids,due_times
    from (
      select p.entity_id,p.due_at from api_private.catalogue_tag_pending_documents p
      where p.content_type=kind and p.due_at<=clock_timestamp()
      order by p.due_at,p.entity_id limit 40
    ) queued;
  if ids is null then return jsonb_build_object('skipped','already_running'); end if;

  result:=api_private.check_catalogue_tag_batch(ids,kind,40,false);
  if not result ? 'skipped' then
    -- Source changes can enqueue a newer check while this batch is running.
    delete from api_private.catalogue_tag_pending_documents p
      using unnest(ids,due_times) as checked(entity_id,due_at)
      where p.content_type=kind and p.entity_id=checked.entity_id and p.due_at=checked.due_at;
  end if;
  return result;
end $fn$;
revoke all on function api_private.check_pending_catalogue_tags() from public,anon,authenticated;

insert into public.admin_automations(slug,name,description,managed_by,enabled,schedule,trigger,action)
values ('catalogue_knowledge_tag_recent','Catalogue knowledge links for changed content',
  'Check newly published and updated catalogue records in bounded batches.',
  'system',true,'* * * * *','{"type":"schedule"}',
  jsonb_build_object('type','cron','command',
    'set statement_timeout=''25s''; select api_private.check_pending_catalogue_tags();'))
on conflict(slug) do nothing;

select cron.schedule(a.slug,a.schedule,public.admin_automation_effective_command(a.slug,a.action->>'command'))
from public.admin_automations a where a.slug='catalogue_knowledge_tag_recent' and a.enabled;

-- Give every format a full sweep under the new rules. Existing verified links
-- remain available while the bounded worker re-evaluates the archive.
update api_private.catalogue_tag_progress set cursor=null,last_batch_at=null,sweep_completed_at=null;

-- CMS pages have an existing public detail route.
do $patch$
declare
  definition text:=pg_get_functiondef('public.get_catalogue_knowledge_links(uuid,integer)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('public.get_catalogue_knowledge_links(uuid,integer)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  anchor constant text:=$old$'brand','podcast','place','cultural_variant')$old$;
begin
  if strpos(code_definition,anchor)=0 then raise exception 'Catalogue public format list changed'; end if;
  execute replace(definition,anchor,$new$'brand','podcast','place','cultural_variant','cms_page')$new$);
end $patch$;
