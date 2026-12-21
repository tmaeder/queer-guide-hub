-- Run against the migrated database. Scanner fixtures and cursor updates roll back.
begin;

create temporary table catalogue_match_fixture
as select * from api_private.catalogue_tag_documents with no data;

create or replace function api_private.catalogue_tag_batch(p_type text,p_after uuid,p_limit integer)
returns setof api_private.catalogue_tag_documents
language sql stable set search_path='' as $fixture$
  select * from pg_temp.catalogue_match_fixture
  where content_type=p_type and entity_id>p_after order by entity_id limit p_limit
$fixture$;

do $test$
declare
  term record;
  heading_id uuid:=gen_random_uuid();
  incidental_id uuid:=gen_random_uuid();
  structured_id uuid:=gen_random_uuid();
  split_id uuid:=gen_random_uuid();
  topic_id uuid:=gen_random_uuid();
  negation_id uuid:=gen_random_uuid();
  subtitle_id uuid:=gen_random_uuid();
  after_divider_id uuid:=gen_random_uuid();
  long_body_id uuid:=gen_random_uuid();
  long_mention_id uuid:=gen_random_uuid();
  body_programme_id uuid:=gen_random_uuid();
  unrelated_programme_id uuid:=gen_random_uuid();
  guide_attribute_id uuid:=gen_random_uuid();
  product_attribute_id uuid:=gen_random_uuid();
  pending_review_id uuid:=gen_random_uuid();
  legacy_venue_id uuid:=gen_random_uuid();
  review_time timestamptz:=now()-interval '5 minutes';
  attribute_id uuid;
  drag_id uuid;
  result jsonb;
begin
  select t.* into strict term
  from api_private.catalogue_tag_terms t
  where t.canonical_name and t.unique_term and t.headline_eligible
    and t.term ~ '^[a-z]+ [a-z]+$'
    and not exists (select 1 from api_private.catalogue_tag_terms other
      where other.id=t.id and numnode(other.phrase)=1)
  order by t.term limit 1;
  select t.id into strict drag_id from api_private.catalogue_tag_vocabulary t where t.slug='drag';
  select t.id into strict attribute_id from api_private.catalogue_tag_terms t
  where t.marketplace_attribute and t.canonical_name and t.unique_term
  order by t.term limit 1;

  insert into pg_temp.catalogue_match_fixture(content_type,entity_id,title,slug,body,labels)
  values
    ('guide',heading_id,'Guide to '||term.term,null,'Public guide programme','[]'),
    ('guide',incidental_id,'Open house',null,'A nearby exhibition mentions '||term.term||'.','[]'),
    ('guide',structured_id,'Resource guide',null,'Explicitly tagged by the editor',jsonb_build_array(term.id)),
    ('guide',split_id,'Weekend guide',null,replace(term.term,' ','. '),'[]'),
    ('guide',topic_id,'Programme notes',null,'This guide focuses on '||term.term||'.','[]'),
    ('guide',negation_id,'Visitor guide',null,'This guide does not focus on '||term.term||'.','[]'),
    ('guide',subtitle_id,term.term||': an introduction',null,null,'[]'),
    ('guide',after_divider_id,'Film roundup: '||term.term,null,null,'[]'),
    ('guide',long_body_id,'Visitor notes',null,repeat('filler word ',18000)||'. This guide examines '||term.term||'.','[]'),
    ('guide',long_mention_id,'Other reading',null,repeat(split_part(term.term,' ',1)||' filler ',18000)
      ||'. A different guide mentions '||term.term||'.','[]'),
    ('guide',guide_attribute_id,'Neighbourhood guide',null,null,jsonb_build_array(attribute_id)),
    ('event',body_programme_id,'Saturday programme',null,'Doors open at seven. Join us for a drag show with local performers.','[]'),
    ('event',unrelated_programme_id,'Saturday talks',null,'A drag show is happening next door. Our programme features talks.','[]'),
    ('marketplace',product_attribute_id,'Marketplace item',null,null,jsonb_build_array(attribute_id));

  update api_private.catalogue_tag_progress set cursor=null where content_type in ('event','guide','marketplace');
  result:=api_private.check_catalogue_tags('guide',11,true);
  if (result->>'scanned')::int<>11 or exists(
    select 1 from api_private.catalogue_tag_checks
    where entity_id in (heading_id,incidental_id,structured_id,split_id,topic_id,negation_id,subtitle_id,after_divider_id,long_body_id,long_mention_id,guide_attribute_id)
  ) then raise exception 'Dry-run counts or side effects changed: %',result; end if;

  perform api_private.check_catalogue_tags('guide',11,false);
  perform api_private.check_catalogue_tags('event',2,false);
  perform api_private.check_catalogue_tags('marketplace',1,false);
  if not exists(select 1 from api_private.catalogue_tag_checks where entity_id=heading_id
    and linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=structured_id
      and linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=topic_id
      and linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=subtitle_id
      and linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=after_divider_id
      and candidates @> array[term.id::uuid] and not linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=long_body_id
      and rules_version=3 and candidates @> array[term.id::uuid] and linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=long_mention_id
      and candidates @> array[term.id::uuid] and not linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=body_programme_id
      and linked_tags @> array[drag_id])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=unrelated_programme_id
      and candidates @> array[drag_id] and not linked_tags @> array[drag_id])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=incidental_id
      and candidates @> array[term.id::uuid] and not linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=negation_id
      and candidates @> array[term.id::uuid] and not linked_tags @> array[term.id::uuid])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=split_id
      and not candidates @> array[term.id::uuid])
  then raise exception 'Explicit, incidental or cross-sentence matching changed for %',term.term; end if;
  if not exists(select 1 from api_private.catalogue_tag_checks where entity_id=guide_attribute_id
      and candidates @> array[attribute_id] and not linked_tags @> array[attribute_id])
    or not exists(select 1 from api_private.catalogue_tag_checks where entity_id=product_attribute_id
      and linked_tags @> array[attribute_id])
  then raise exception 'Marketplace attribute escaped its scope or failed to link'; end if;

  update api_private.catalogue_tag_checks set checked_at=review_time-interval '1 minute'
  where entity_id in (body_programme_id,unrelated_programme_id);

  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,status,source,reviewed_at)
  values
    ('event',body_programme_id,drag_id,'drag','approved','catalogue-test',review_time),
    ('event',unrelated_programme_id,drag_id,'drag','rejected','catalogue-test',review_time),
    ('event',pending_review_id,drag_id,'drag','pending','catalogue-test',null),
    ('venues',legacy_venue_id,drag_id,'drag','superseded','catalogue-test',review_time);

  perform api_private.enqueue_recent_catalogue_tag_documents();
  if (select count(*) from api_private.catalogue_tag_pending_documents
    where content_type='event' and entity_id in (body_programme_id,unrelated_programme_id)
      and due_at=review_time)<>2
    or not exists(select 1 from api_private.catalogue_tag_pending_documents
      where content_type='venue' and entity_id=legacy_venue_id and due_at=review_time)
    or exists(select 1 from api_private.catalogue_tag_pending_documents where entity_id=pending_review_id)
  then raise exception 'Tag decisions did not schedule the correct catalogue refresh'; end if;

  update api_private.catalogue_tag_checks set checked_at=review_time
  where entity_id in (body_programme_id,unrelated_programme_id);
  delete from api_private.catalogue_tag_pending_documents
  where content_type='event' and entity_id in (body_programme_id,unrelated_programme_id);
  perform api_private.enqueue_recent_catalogue_tag_documents();
  if exists(select 1 from api_private.catalogue_tag_pending_documents
    where content_type='event' and entity_id in (body_programme_id,unrelated_programme_id))
  then raise exception 'Reviewed tags were queued again after a fresh catalogue check'; end if;

  if exists(select 1 from public.get_catalogue_knowledge_links(term.id,100)
      where entity_id in (heading_id,incidental_id,structured_id,split_id,topic_id,negation_id))
    or has_table_privilege('anon','api_private.catalogue_tag_checks','select')
    or has_function_privilege('authenticated','api_private.check_catalogue_tags(text,integer,boolean)','execute')
  then raise exception 'Catalogue scanner or unpublished fixture links are exposed'; end if;
end
$test$;

select 'Catalogue evidence, review refresh, phrase boundaries, dry run and publication checks passed' as result;
rollback;
