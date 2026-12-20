-- Scan source text and explicit topic fields against the active knowledge vocabulary.
-- Keep lexical hits for coverage. Publish only unambiguous, supported links.
create function api_private.catalogue_tag_translations(p_values jsonb)
returns text language sql immutable parallel safe set search_path='' as $fn$
  select string_agg(value#>>'{}',E'\n\n' order by key)
  from jsonb_each(case when jsonb_typeof(p_values)='object' then p_values else '{}' end)
  where jsonb_typeof(value)='string'
$fn$;

create view api_private.catalogue_search_tag_documents as
select d.entity_type as content_type, d.entity_id, d.title, d.slug,
  concat_ws(E'\n\n',d.description,g.intro_md,g.route_notes_md,t.long_description,
    api_private.catalogue_tag_translations(t.name_i18n),api_private.catalogue_tag_translations(t.description_i18n),
    case when d.entity_type='guide' then array_to_string(g.audience_tags,E'\n\n') end,
    case when d.entity_type='guide' then (
      select string_agg(s.body_md,E'\n\n' order by s.position)
      from public.guide_sections s where s.guide_id=g.id
    ) end) as body,
  -- Guide audience labels also carry neighbourhood names such as Wedding.
  (case when d.entity_type<>'guide' and jsonb_typeof(d.facets->'tags')='array'
    then d.facets->'tags' else '[]'::jsonb end)
    || case when d.entity_type in ('festival','guide','milestone','marketplace','news')
      then jsonb_build_array(d.facets->>'category',d.facets->>'subcategory')
      else '[]'::jsonb end as labels
from public.search_documents d
left join public.guides g on d.entity_type='guide' and g.id=d.entity_id
left join public.unified_tags t on d.entity_type='tag' and t.id=d.entity_id
where not d.safety_gated and d.entity_type in ('city','country','cultural_node','festival','group','guide',
  'hotel','landmark','marketplace','milestone','organization','personality','queer_village','tag','venue')
  and (d.entity_type<>'guide' or (g.status='published' and not g.safety_gated))
  and (d.entity_type<>'tag' or (t.status='active' and t.merged_into_id is null and not t.is_adult and not t.is_sensitive))
  and (d.entity_type<>'group' or exists (
    select 1 from public.community_groups c where c.id=d.entity_id and not c.is_private
      and c.archived_at is null and c.duplicate_of_id is null))
  and (d.entity_type<>'venue' or exists (
    select 1 from public.venues v where v.id=d.entity_id and not v.safety_gated
      and v.category is distinct from 'cruising' and v.duplicate_of_id is null))
  and (d.entity_type<>'organization' or exists (
    select 1 from public.organizations o where o.id=d.entity_id and o.status='active'
      and not o.safety_gated and o.duplicate_of_id is null))
  and (d.entity_type<>'personality' or exists (
    select 1 from public.personalities p where p.id=d.entity_id and p.visibility='public'))
  and (d.entity_type<>'milestone' or exists (
    select 1 from public.milestones m where m.id=d.entity_id and m.status='published' and not m.safety_gated))
  and (d.entity_type<>'hotel' or exists (
    select 1 from public.hotels h where h.id=d.entity_id and h.archived_at is null and not h.safety_gated))
  and (d.entity_type<>'festival' or exists (
    select 1 from public.festivals f where f.id=d.entity_id and f.listed
      and not public.location_is_high_risk(f.country_id,f.city_id)))
  and (d.entity_type<>'queer_village' or exists (
    select 1 from public.queer_villages v where v.id=d.entity_id and not v.safety_gated))
  and (d.entity_type<>'landmark' or exists (
    select 1 from public.geo_places p where p.id=d.entity_id and not p.safety_gated and p.duplicate_of_id is null))
  and (d.entity_type<>'cultural_node' or exists (
    select 1 from public.cultural_nodes c where c.id=d.entity_id and c.status='published'))
  and (d.entity_type<>'marketplace' or exists (
    select 1 from public.marketplace_listings m where m.id=d.entity_id and m.status='active'
      and coalesce(m.content_rating,'sfw') in ('sfw','suggestive') and m.archived_at is null and m.duplicate_of_id is null));

create view api_private.catalogue_event_tag_documents as
select 'event'::text as content_type,e.id as entity_id,e.title,e.slug,
  concat_ws(E'\n\n',e.description,e.admission_rules,e.dress_code,
    api_private.catalogue_tag_translations(e.title_i18n),api_private.catalogue_tag_translations(e.description_i18n)) as body,
  to_jsonb(coalesce(e.tags,'{}'::text[])||coalesce(e.target_groups::text[],'{}'::text[])
    ||coalesce(e.pride_subtypes::text[],'{}'::text[])) as labels
from public.events e where e.is_public and not e.safety_gated and e.duplicate_of_id is null
  and e.review_status in ('approved','auto') and e.status in ('active','unconfirmed','completed');

create view api_private.catalogue_news_tag_documents as
select 'news'::text as content_type,n.id as entity_id,n.title,n.slug,
  concat_ws(E'\n\n',n.excerpt,n.content,
    api_private.catalogue_tag_translations(n.title_i18n),api_private.catalogue_tag_translations(n.description_i18n)) as body,
  to_jsonb(coalesce(n.tags,'{}'::text[]))||jsonb_build_array(n.category_canonical) as labels
from public.news_articles n
where n.published_at<=now() and n.archived_at is null and n.duplicate_of_id is null;

create view api_private.catalogue_tag_documents as
select * from api_private.catalogue_search_tag_documents
union all select * from api_private.catalogue_event_tag_documents
union all select * from api_private.catalogue_news_tag_documents
union all
select 'cms_page',p.id,p.title,p.slug,concat_ws(E'\n\n',p.subtitle,p.excerpt,p.body_html),to_jsonb(coalesce(p.tags,'{}'::text[]))
from public.cms_pages p where p.workflow_state='published' and p.visibility_level='public'
union all
select 'news_story',s.id,s.title,s.slug,s.summary,to_jsonb(coalesce(s.top_tags,'{}'::text[]))
from public.news_stories s join public.news_articles n on n.id=s.hero_article_id
where n.published_at<=now() and n.archived_at is null and n.duplicate_of_id is null
union all
select 'observance',o.id,o.name,o.slug,concat_ws(E'\n\n',o.summary,o.body),
  case when o.tag_id is null then '[]'::jsonb else jsonb_build_array(o.tag_id) end
from public.observances o where o.status='published'
union all
select 'topic_hub',h.id,h.title,h.slug,h.description,to_jsonb(coalesce(h.tag_cluster,'{}'::text[]))
from public.topic_hubs h where h.is_published and not h.adult
union all
select 'tour_departure',t.id,t.title,null,concat_ws(E'\n\n',t.summary,t.description),
  jsonb_build_array(t.tour_type,t.audience)
from public.tour_departures t left join public.events e on e.id=t.event_id
where t.published and (t.event_id is null or (e.is_public and not e.safety_gated
  and e.duplicate_of_id is null and e.review_status in ('approved','auto')))
union all
select 'competition',c.id,c.name,c.slug,null,jsonb_build_array(c.kind,c.format,c.category)
from public.competitions c
union all
select 'competition_edition',c.id,c.title,c.slug,null,jsonb_build_array(parent.kind,parent.format,parent.category)
from public.competition_editions c join public.competitions parent on parent.id=c.competition_id
where c.seo_indexable and c.duplicate_of_id is null
union all
select 'marketplace_collection',c.id,c.title,c.slug,c.subtitle,'[]'::jsonb
from public.marketplace_collections c where c.status='published' and c.published_at<=now()
union all
select 'topic_cluster',c.id,c.name,c.slug,c.description,'[]'::jsonb
from public.topic_clusters c where c.status='active'
union all
select 'cms_content',c.id,coalesce(c.title->>'en',c.slug),c.slug,
  concat_ws(E'\n\n',api_private.catalogue_tag_translations(c.title),
    api_private.catalogue_tag_translations(c.description),c.body_html),to_jsonb(coalesce(c.tags,'{}'::text[]))
from public.cms_content c where c.workflow_state='published' and c.visibility_level='public' and c.deleted_at is null
union all
select 'competition_episode',c.id,c.title,null,null,'[]'::jsonb
from public.competition_episodes c join public.competition_editions e on e.id=c.edition_id
where e.seo_indexable and e.duplicate_of_id is null
union all
select 'cultural_variant',v.id,v.label,n.slug,null,'[]'::jsonb
from public.cultural_variants v join public.cultural_nodes n on n.id=v.node_id
where v.status='published' and n.status='published'
union all
select 'brand',b.id,b.display_name,b.slug,b.story,
  case when b.ownership_review_status='verified' then to_jsonb(coalesce(b.ownership_tags,'{}'::text[]))
    else '[]'::jsonb end
from public.marketplace_brands b where b.status='approved' and b.publication_status='published'
union all
select 'podcast',n.id,n.name,n.slug,n.description,'[]'::jsonb
from public.news_sources n where n.is_active and n.feed_type='podcast'
union all
select 'place',p.id,p.name,p.slug,p.description,'[]'::jsonb
from public.geo_places p where not p.safety_gated and p.duplicate_of_id is null
  and p.seo_indexable and p.place_type not in ('city','country','village','landmark')
union all
select 'knowledge_entry',k.id,k.name,k.slug,k.description,jsonb_build_array(k.category)
from public.knowledge_base k where k.is_active
union all
select 'community_post',p.id,coalesce(p.link_title,''),null,concat_ws(E'\n\n',p.content,p.link_description),'[]'::jsonb
from public.community_posts p where p.visibility='public'
union all
select 'group_collection',c.id,c.name,c.slug,c.description,'[]'::jsonb
from public.group_collections c join public.community_groups g on g.id=c.group_id
where not g.is_private and g.archived_at is null and g.duplicate_of_id is null
union all
select 'trip',t.id,t.title,null,t.description,'[]'::jsonb
from public.trips t where t.is_public;

create function api_private.catalogue_tag_normalize(p_text text)
returns text language sql immutable parallel safe set search_path='' as $fn$
  select btrim(regexp_replace(lower(normalize(coalesce(p_text,''))), '[^[:alnum:]#]+', ' ', 'g'))
$fn$;

create view api_private.catalogue_tag_vocabulary as
select t.id,t.slug,t.entity_kind,t.is_adult,t.is_sensitive,t.enrichment_status,t.name,
  t.deprecated_at,t.publication_role,t.name_i18n,t.canonical_entity_type,t.canonical_entity_id
from public.unified_tags t
where t.status='active' and t.merged_into_id is null and t.deprecated_at is null;

-- Rebuild approved vocabulary periodically. Match whole phrases only after
-- an indexed first-word lookup.
create materialized view api_private.catalogue_tag_terms as
with raw_terms as (
    select v.id, spelling.label, spelling.kind
    from api_private.catalogue_tag_vocabulary v
    cross join lateral (values(v.name,'name'),(v.slug,'slug'),(v.id::text,'key')) spelling(label,kind)
    union all
    select a.canonical_tag_id,a.alias_name,
      case when a.alias_type in ('covers','historical','brand_name') then 'mention' else 'alias' end
    from public.tag_aliases a where a.review_status='approved'
    union all
    select v.id,translation.value#>>'{}','mention'
    from api_private.catalogue_tag_vocabulary v
    cross join lateral jsonb_each(case when jsonb_typeof(v.name_i18n)='object' then v.name_i18n else '{}' end) translation
    where jsonb_typeof(translation.value)='string'
  ), terms as materialized (
    select v.id,api_private.catalogue_tag_normalize(spelling.label) as term,
      bool_or(spelling.kind='name') as canonical_name,
      bool_or(spelling.kind<>'mention') as structured,
      bool_or(v.entity_kind='attribute') as marketplace_attribute,
      bool_or(v.entity_kind in ('concept','descriptor') and v.publication_role='article'
        and not v.is_adult and not v.is_sensitive
        and v.enrichment_status#>>'{directory_review,require_assignment_review}' is distinct from 'true') as headline_eligible
    from raw_terms spelling join api_private.catalogue_tag_vocabulary v on v.id=spelling.id
    group by v.id,api_private.catalogue_tag_normalize(spelling.label)
  )
  select *,count(*) over(partition by term)=1 as unique_term,
    count(*) filter(where not marketplace_attribute) over(partition by term)=1 as unique_non_attribute,
    (tsvector_to_array(to_tsvector('pg_catalog.simple',split_part(term,' ',1))))[1] as first_word,
    phraseto_tsquery('pg_catalog.simple',term) as phrase
  from terms where term<>'';

create unique index catalogue_tag_terms_term_tag on api_private.catalogue_tag_terms(term,id);

create index catalogue_tag_terms_first_word on api_private.catalogue_tag_terms(first_word);

analyze api_private.catalogue_tag_terms;

create table api_private.catalogue_tag_checks (
  content_type text not null,
  entity_id uuid not null,
  copy_hash text not null,
  checked_at timestamptz not null default clock_timestamp(),
  candidates uuid[] not null,
  linked_tags uuid[] not null,
  primary key(content_type,entity_id)
);

create index catalogue_tag_checks_linked on api_private.catalogue_tag_checks using gin(linked_tags)
where cardinality(linked_tags)>0;

create table api_private.catalogue_tag_progress (
  content_type text primary key,
  cursor uuid,
  last_batch_at timestamptz,
  sweep_completed_at timestamptz
);

insert into api_private.catalogue_tag_progress(content_type)
select unnest(array['brand','city','cms_content','cms_page','community_post','competition','competition_edition',
  'competition_episode','country','cultural_node','cultural_variant','event','festival','group','group_collection',
  'guide','hotel','knowledge_entry','landmark','marketplace','marketplace_collection','milestone','news','news_story',
  'observance','organization','personality','place','podcast','queer_village','tag','topic_cluster','topic_hub',
  'tour_departure','trip','venue']);

create function api_private.catalogue_tag_hash(p_title text,p_body text,p_labels jsonb)
returns text language sql immutable parallel safe set search_path='' as $fn$
  select md5(jsonb_build_array(p_title,p_body,p_labels)::text)
$fn$;

create function api_private.catalogue_tag_batch(p_type text,p_after uuid,p_limit integer)
returns setof api_private.catalogue_tag_documents
language plpgsql stable set search_path='' set plan_cache_mode='force_custom_plan' set jit='off' as $fn$
begin
  if p_type='event' then
    return query select d.* from api_private.catalogue_event_tag_documents d
      where d.entity_id>p_after order by d.entity_id limit p_limit;
  elsif p_type='news' then
    return query select d.* from api_private.catalogue_news_tag_documents d
      where d.entity_id>p_after order by d.entity_id limit p_limit;
  elsif p_type in ('city','country','cultural_node','festival','group','guide','hotel','landmark',
    'marketplace','milestone','organization','personality','queer_village','tag','venue') then
    return query select d.content_type,page.entity_id,d.title,d.slug,d.body,d.labels
    from (
      select sd.entity_id from public.search_documents sd
      where sd.entity_type=p_type and sd.entity_id>p_after and not sd.safety_gated
      order by sd.entity_id limit p_limit
    ) page
    left join lateral (
      select d.* from api_private.catalogue_search_tag_documents d
      where d.content_type=p_type and d.entity_id=page.entity_id offset 0
    ) d on true;
  else
    return query select d.* from api_private.catalogue_tag_documents d
      where d.content_type=p_type and d.entity_id>p_after order by d.entity_id limit p_limit;
  end if;
end $fn$;

create function api_private.check_catalogue_tags(
  p_type text default null, p_batch integer default 500, p_dry_run boolean default true
) returns jsonb language plpgsql set search_path='' set plan_cache_mode='force_custom_plan' set jit='off' as $fn$
declare
  progress api_private.catalogue_tag_progress;
  batch_limit integer;
  scanned integer;
  rows_seen integer;
  linked integer;
  matches integer;
  last_id uuid;
begin
  if p_batch is null or p_batch not between 1 and 2000 or p_dry_run is null then
    raise exception 'Invalid tag scan batch';
  end if;
  if not p_dry_run and exists (select 1 from public.admin_automations
    where slug='catalogue_knowledge_tag_check' and not enabled) then
    return jsonb_build_object('skipped','paused');
  end if;
  select * into progress from api_private.catalogue_tag_progress
  where (p_type is not null and content_type=p_type)
    or (p_type is null and (sweep_completed_at is null or sweep_completed_at<now()-interval '1 day'))
  order by last_batch_at nulls first,content_type
  limit 1 for update skip locked;
  if not found then
    if p_type is not null and not exists (
      select 1 from api_private.catalogue_tag_progress where content_type=p_type
    ) then raise exception 'Unknown public content type: %',p_type; end if;
    if exists (select 1 from api_private.catalogue_tag_progress
      where (p_type is not null and content_type=p_type)
        or (p_type is null and (sweep_completed_at is null or sweep_completed_at<now()-interval '1 day'))
    ) then return jsonb_build_object('skipped','already_running'); end if;
    return jsonb_build_object('skipped','caught_up');
  end if;

  -- Full publisher article bodies cost more to tokenize than directory copy.
  batch_limit:=least(p_batch,case progress.content_type when 'news' then 100 else 350 end);

  with page as materialized (
    select * from api_private.catalogue_tag_batch(progress.content_type,
      coalesce(progress.cursor,'00000000-0000-0000-0000-000000000000'::uuid),batch_limit)
  ), docs as materialized (
    select * from page where content_type is not null
  ), searchable as materialized (
    select d.entity_id,
      api_private.catalogue_tag_normalize(d.title) as heading,
      d.body as source_body,
      d.labels
    from docs d
  ), tokenized as materialized (
    select s.entity_id,s.heading,
      to_tsvector('pg_catalog.simple',s.heading) as title_vector,
      -- Keep a position between sentences and paragraphs so phrases cannot
      -- match across them. The text-search parser ignores markup tags.
      to_tsvector('pg_catalog.simple',replace(
        translate(replace(normalize(coalesce(s.source_body,'')),'</p>','</p>|'),E'.!?;\n','|||||'),
        '|',' catalogueparagraphboundary ')) as body_vector
    from searchable s
  ), words as materialized (
    select s.entity_id,w.word
    from tokenized s cross join lateral unnest(tsvector_to_array(s.title_vector||s.body_vector)) w(word)
  ), potential_phrases as materialized (
    select w.entity_id,v.id,v.term,v.phrase,v.unique_term,v.canonical_name,v.headline_eligible
    from words w join api_private.catalogue_tag_terms v on v.first_word=w.word
  ), written_evidence as (
    select s.entity_id,v.id,
      v.unique_term and v.canonical_name and v.headline_eligible and strpos(v.term,' ')>0
      and (s.heading in (v.term,'guide to '||v.term,'introduction to '||v.term,'what is '||v.term)
        or (progress.content_type='event' and s.heading in (v.term||' workshop',v.term||' social',v.term||' festival')))
      and progress.content_type in ('cms_page','cultural_node','event','guide','milestone','news','news_story','topic_hub')
      as eligible
    from potential_phrases v join tokenized s on s.entity_id=v.entity_id
    where numnode(v.phrase)=1 or s.title_vector @@ v.phrase or s.body_vector @@ v.phrase
  ), editorial_headings as materialized (
    select s.entity_id,api_private.catalogue_tag_normalize(coalesce(section[1],section[2])) as label
    from searchable s
    cross join lateral regexp_matches(coalesce(s.source_body,''),
      '<h[1-4][^>]*>([^<]+)</h[1-4]>|^[[:blank:]]*#{1,6}[[:blank:]]+([^\n]+)', 'gim') section
    where progress.content_type in ('cms_page','cultural_node','guide','milestone','news','news_story','topic_cluster','topic_hub')
    union all
    select s.entity_id,api_private.catalogue_tag_normalize(topic[1])
    from searchable s
    cross join lateral regexp_matches(coalesce(s.source_body,''),
      '(?:^|[.\n])[[:blank:]]*(?:this (?:guide|article|event|exhibition|course|film) (?:covers|explores|focuses on|is about|is dedicated to)|(?:theme|topic):)[[:blank:]]+([^.,;!?\n<]+)', 'gi') topic
    where progress.content_type in ('cms_page','cultural_node','event','guide','milestone','news','news_story','topic_cluster','topic_hub')
  ), heading_evidence as (
    select s.entity_id,v.id,v.unique_term and v.canonical_name and v.headline_eligible and strpos(v.term,' ')>0 as eligible
    from editorial_headings s join api_private.catalogue_tag_terms v on v.term=s.label
  ), structured_labels as materialized (
    select s.entity_id,api_private.catalogue_tag_normalize(label) as label
    from searchable s
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s.labels)='array' then s.labels else '[]' end) label
  ), explicit_evidence as (
    select s.entity_id,v.id,
      v.structured and case when progress.content_type in ('marketplace','marketplace_collection')
        then v.unique_term else v.unique_non_attribute and not v.marketplace_attribute end as eligible
    from structured_labels s join api_private.catalogue_tag_terms v on v.term=s.label
  ), identity_evidence as (
    select d.entity_id,v.id,true as eligible
    from docs d join api_private.catalogue_tag_vocabulary v on v.canonical_entity_id=d.entity_id
      and v.canonical_entity_type=case d.content_type when 'queer_village' then 'village' else d.content_type end
    where v.publication_role='entity_redirect'
  ), matched as (
    select e.entity_id,e.id,bool_or(e.eligible) as eligible
    from (
      select * from written_evidence union all select * from explicit_evidence
      union all select * from heading_evidence union all select * from identity_evidence
    ) e
    where progress.content_type<>'tag' or e.entity_id<>e.id
    group by e.entity_id,e.id
  ), resolved as (
    select u.entity_id,array_agg(u.id order by u.id) as candidates,
      array_agg(u.id order by u.id) filter(where u.eligible and not exists (
        select 1 from public.tag_suggestions s
        where s.entity_id=u.entity_id and s.tag_id=u.id and s.status in ('rejected','superseded')
          and s.entity_type in (progress.content_type,progress.content_type||'s',
            case progress.content_type when 'marketplace' then 'marketplace_listing' when 'group' then 'community_group' end)
      )) as linked_tags
    from matched u group by u.entity_id
  ), results as materialized (
    select d.entity_id,api_private.catalogue_tag_hash(d.title,d.body,d.labels) as copy_hash,
      coalesce(r.candidates,'{}') as candidates,coalesce(r.linked_tags,'{}') as linked_tags
    from docs d left join resolved r on r.entity_id=d.entity_id
  ), saved as (
    insert into api_private.catalogue_tag_checks(content_type,entity_id,copy_hash,candidates,linked_tags)
    select progress.content_type,r.entity_id,r.copy_hash,r.candidates,r.linked_tags
    from results r where not p_dry_run
    on conflict(content_type,entity_id) do update set copy_hash=excluded.copy_hash,
      checked_at=excluded.checked_at,candidates=excluded.candidates,linked_tags=excluded.linked_tags
    where (catalogue_tag_checks.copy_hash,catalogue_tag_checks.candidates,catalogue_tag_checks.linked_tags)
      is distinct from (excluded.copy_hash,excluded.candidates,excluded.linked_tags)
    returning entity_id
  )
  select count(*),coalesce(sum(cardinality(r.candidates)),0),coalesce(sum(cardinality(r.linked_tags)),0),
    (select count(*) from page),(select max(p.entity_id::text)::uuid from page p)
  into scanned,matches,linked,rows_seen,last_id from results r;

  if not p_dry_run then
    update api_private.catalogue_tag_progress set last_batch_at=clock_timestamp(),
      cursor=case when rows_seen=batch_limit then last_id end,
      sweep_completed_at=case when rows_seen<batch_limit then clock_timestamp() else sweep_completed_at end
    where content_type=progress.content_type;
  end if;
  return jsonb_build_object('content_type',progress.content_type,'scanned',scanned,
    'candidate_pairs',matches,'linked_pairs',linked,'complete_sweep',rows_seen<batch_limit,'dry_run',p_dry_run);
end $fn$;

revoke all on api_private.catalogue_tag_documents,api_private.catalogue_search_tag_documents,
  api_private.catalogue_event_tag_documents,api_private.catalogue_news_tag_documents,api_private.catalogue_tag_vocabulary,
  api_private.catalogue_tag_terms,
  api_private.catalogue_tag_checks,api_private.catalogue_tag_progress from public,anon,authenticated;

revoke all on function api_private.check_catalogue_tags(text,integer,boolean),
  api_private.catalogue_tag_batch(text,uuid,integer) from public,anon,authenticated;

-- Resolve each public link against current catalogue text at read time. Stale
-- scans cannot expose unpublished copy or revive an editor's rejection.
create function public.get_catalogue_knowledge_links(p_tag_id uuid,p_limit integer default 30)
returns table(content_type text,entity_id uuid,title text,slug text)
language sql stable security definer set search_path='' set jit='off' as $fn$
  with stored as materialized (
    select c.content_type,c.entity_id,c.copy_hash,
      row_number() over(partition by c.content_type order by c.entity_id) as type_rank
    from api_private.catalogue_tag_checks c
    where cardinality(c.linked_tags)>0 and c.linked_tags @> array[p_tag_id]
      and c.content_type in ('event','milestone','guide','cultural_node','festival','hotel','landmark',
        'tag','city','country','news_story','observance','tour_departure','marketplace_collection',
        'venue','organization','personality','marketplace','news','group','queer_village',
        'brand','podcast','place','cultural_variant')
  ), links as (
    select d.content_type,d.entity_id,d.title,d.slug,
      row_number() over(partition by d.content_type order by d.title,d.entity_id) as type_rank
    from stored c
    cross join lateral (
      select * from api_private.catalogue_tag_documents d
      where d.content_type=c.content_type and d.entity_id=c.entity_id
      offset 0
    ) d
    join api_private.catalogue_tag_vocabulary t on t.id=p_tag_id
    where c.type_rank<=least(100,greatest(1,coalesce(p_limit,30)))
      and (not t.is_adult and not t.is_sensitive or auth.uid() is not null)
      and (d.slug is not null or d.content_type in ('group','tour_departure'))
      and c.copy_hash=api_private.catalogue_tag_hash(d.title,d.body,d.labels)
      and not exists(select 1 from public.tag_suggestions s
        where s.entity_id=d.entity_id and s.tag_id=p_tag_id and s.status in ('rejected','superseded')
          and s.entity_type in (d.content_type,d.content_type||'s'))
  )
  select l.content_type,l.entity_id,l.title,l.slug from links l
  order by l.type_rank,l.content_type,l.title,l.entity_id
  limit least(100,greatest(1,coalesce(p_limit,30)))
$fn$;

revoke all on function public.get_catalogue_knowledge_links(uuid,integer) from public;

grant execute on function public.get_catalogue_knowledge_links(uuid,integer) to anon,authenticated,service_role;

insert into public.admin_automations(slug,name,description,managed_by,enabled,schedule,trigger,action)
values
  ('catalogue_knowledge_tag_check','Knowledge tags: catalogue scan',
    'Check a bounded page of public content and link well-supported knowledge terms.',
    'system',true,'* * * * *','{"type":"schedule"}',
    jsonb_build_object('type','cron','command',
      $job$set statement_timeout='30s'; select api_private.check_catalogue_tags(null,500,false);$job$)),
  ('catalogue_knowledge_tag_dictionary','Knowledge tags: refresh match vocabulary',
    'Refresh active canonical spellings and approved aliases used by the catalogue scan.',
    'system',true,'17 */2 * * *','{"type":"schedule"}',
    jsonb_build_object('type','cron','command',
      $job$refresh materialized view concurrently api_private.catalogue_tag_terms;$job$))
on conflict(slug) do nothing;

select cron.schedule(a.slug,a.schedule,public.admin_automation_effective_command(a.slug,a.action->>'command'))
from public.admin_automations a
where a.slug in ('catalogue_knowledge_tag_check','catalogue_knowledge_tag_dictionary')
  and a.enabled and not exists(select 1 from cron.job j where j.jobname=a.slug);
