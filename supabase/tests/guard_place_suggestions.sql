begin;
do $test$
declare
  place_id uuid;
  concept_id uuid;
  fixture uuid:=gen_random_uuid();
  proposal public.tag_suggestions;
begin
  if has_function_privilege('authenticated','api_private.retire_redundant_entity_tags()','execute')
    or has_function_privilege('anon','api_private.guard_place_suggestion()','execute') then
    raise exception 'Private routines exposed';
  end if;
  select id into strict place_id from public.unified_tags where entity_kind='place' and status='active' limit 1;
  select id into strict concept_id from public.unified_tags where entity_kind='concept' and status='active' limit 1;
  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,metadata)
    values ('event',fixture,place_id,'test place','entity-tag-rules-v1','pending','{"origin":"catalogue-linked"}')
    returning * into proposal;
  if proposal.status is distinct from 'superseded' or proposal.reviewed_at is null
    or proposal.metadata#>>'{review_resolution,policy}' is distinct from 'place_reference:v1'
    or proposal.metadata->>'origin' is distinct from 'catalogue-linked' then raise exception 'Place leaked'; end if;
  update public.tag_suggestions set status='pending' where id=proposal.id returning * into strict proposal;
  if proposal.status is distinct from 'superseded' then raise exception 'Place reopened'; end if;
  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status)
    values ('venue',fixture,concept_id,'test topic','entity-tag-rules-v1','pending') returning * into proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Valid topic suppressed'; end if;
  update public.tag_suggestions set tag_id=place_id where id=proposal.id returning * into strict proposal;
  if proposal.status is distinct from 'superseded' then raise exception 'Retargeted place leaked'; end if;
  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status)
    values ('tag',fixture,place_id,'test duplicate','duplicate_warning','pending') returning * into proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Editorial review suppressed'; end if;
  if pg_get_functiondef('api_private.run_entity_tag_field_backfill(integer)'::regprocedure)
    not like '%t.entity_kind <> ''place''%catalogue-linked%' then raise exception 'Producer filter missing'; end if;
  if pg_get_functiondef('api_private.run_entity_tag_machine_verdicts(integer)'::regprocedure)
    not like '%api_private.retire_redundant_entity_tags()%' then raise exception 'Sweep missing'; end if;
end
$test$;
rollback;
