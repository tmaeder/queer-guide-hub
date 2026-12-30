begin;
do $test$
declare
  place_id uuid;
  concept_id uuid;
  fixture uuid:=gen_random_uuid();
  reviewer uuid:=gen_random_uuid();
  held_metadata jsonb:='{"origin":"catalogue-linked","manual_hold":true,"review_resolution":{"policy":"older"}}';
  proposal public.tag_suggestions;
  before_sweep jsonb;
  after_sweep jsonb;
begin
  if exists (
    select from pg_proc p
    where p.oid in ('api_private.retire_redundant_entity_tags()'::regprocedure,
                    'api_private.guard_place_suggestion()'::regprocedure)
      and (p.proacl is null or exists (
        select from aclexplode(p.proacl) a where a.grantee <> p.proowner
      ))
  ) then raise exception 'Private routines exposed'; end if;
  select id into strict place_id from public.unified_tags where entity_kind='place' and status='active' limit 1;
  select id into strict concept_id from public.unified_tags where entity_kind='concept' and status='active' limit 1;

  -- Preserve protected metadata, existing actor, timestamp, reason and pending state.
  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,metadata,reviewed_by,reason)
    values ('event',fixture,place_id,'fixture held place','tag-review-containment-fixture','pending',held_metadata,reviewer,'Original reason')
    returning * into proposal;
  if proposal.status is distinct from 'pending' or proposal.reviewed_at is not null
    or proposal.reviewed_by is distinct from reviewer or proposal.metadata is distinct from held_metadata
    or proposal.reason is distinct from 'Original reason' then raise exception 'Held proposal changed'; end if;

  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,metadata)
    values ('event',fixture,place_id,'fixture machine place','entity-tag-rules-v1','pending','{"origin":"catalogue-linked"}')
    returning * into proposal;
  if proposal.status is distinct from 'pending' or proposal.reviewed_at is not null
    or proposal.metadata is distinct from '{"origin":"catalogue-linked"}'::jsonb then raise exception 'Machine proposal silently decided'; end if;
  update public.tag_suggestions set status='pending' where id=proposal.id returning * into strict proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Pending proposal silently decided again'; end if;

  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status)
    values ('venue',fixture,concept_id,'fixture topic','entity-tag-rules-v1','pending') returning * into proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Valid topic suppressed'; end if;
  update public.tag_suggestions set tag_id=place_id where id=proposal.id returning * into strict proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Retargeted proposal silently decided'; end if;
  insert into public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status)
    values ('tag',fixture,place_id,'fixture editorial','duplicate_warning','pending') returning * into proposal;
  if proposal.status is distinct from 'pending' then raise exception 'Editorial review suppressed'; end if;

  if pg_get_functiondef('api_private.run_entity_tag_field_backfill(integer)'::regprocedure)
    not like '%t.entity_kind <> ''place''%catalogue-linked%' then raise exception 'Producer filter missing'; end if;
  if pg_get_functiondef('api_private.run_entity_tag_machine_verdicts(integer)'::regprocedure)
    not like '%api_private.retire_redundant_entity_tags()%' then raise exception 'Sweep caller missing'; end if;
  select jsonb_agg(to_jsonb(s) order by s.id) into before_sweep from public.tag_suggestions s where s.entity_id=fixture;
  if api_private.retire_redundant_entity_tags()<>0 then raise exception 'Unexpected automatic retirement'; end if;
  select jsonb_agg(to_jsonb(s) order by s.id) into after_sweep from public.tag_suggestions s where s.entity_id=fixture;
  if before_sweep is distinct from after_sweep then raise exception 'Automatic retirement changed proposal'; end if;
end
$test$;
rollback;
