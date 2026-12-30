-- A location is never a content tag. Supersede only the proposal:
-- 'rejected' would invoke entity_tag_review_changed and rewrite content.
create function api_private.guard_place_suggestion() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
  if exists (select from public.unified_tags t where t.id=new.tag_id and t.entity_kind='place') then
    new.status:='superseded';
    new.reviewed_at:=now();
    new.reason:='Place reference cannot be assigned as a content tag';
    new.metadata:=coalesce(new.metadata,'{}') || jsonb_build_object('review_resolution',
      jsonb_build_object('policy','place_reference:v1','at',now(),'human_reviewed',false));
  end if;
  return new;
end
$fn$;
revoke all on function api_private.guard_place_suggestion() from public,anon,authenticated;

create trigger guard_place_suggestion before insert or update of status,tag_id,entity_type
on public.tag_suggestions for each row
when (new.status='pending' and new.tag_id is not null
  and new.entity_type in ('venue','event','organization','venues','events','organizations'))
execute function api_private.guard_place_suggestion();

-- Assignments can be written after the suggestion in the same import.
-- Recheck committed data in the existing 15-minute sweep. Also catch
-- tags reclassified as places after the original suggestion.
create function api_private.retire_redundant_entity_tags() returns integer
language sql security invoker set search_path='' as $fn$
  with candidates as materialized (
    select s.id, t.entity_kind='place' as place
    from public.tag_suggestions s join public.unified_tags t on t.id=s.tag_id
    where s.status='pending' and s.source='entity-tag-rules-v1'
      and s.entity_type in ('venue','event','organization','venues','events','organizations')
      and s.reviewed_by is null and s.reviewed_at is null
      and not (coalesce(s.metadata,'{}') ?| array['manual_hold','manual_review_required','requires_confirm',
        'force_review','human_reviewed','governance_resolution','hard_blocker','review_resolution'])
      and (t.entity_kind='place' or (
        s.metadata->>'origin' in ('catalogue-linked','imported-tag')
        and t.status='active' and t.merged_into_id is null and not t.is_sensitive and not t.is_adult
        and coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false')='false'
        and exists (
          select from public.unified_tag_assignments a
          where a.entity_id=s.entity_id and a.entity_type=s.entity_type and a.tag_id=s.tag_id
            and a.assignment_source='source-rule-v1' and a.evidence->>'origin' in ('structured-field','mapped-field')
            and a.evidence->>'source_url' like 'https://_%' and nullif(a.evidence->>'fingerprint','') is not null
            and case s.entity_type
              when 'event' then exists (select from public.events e where e.id=s.entity_id and t.slug=any(e.tags)
                and e.enrichment_status#>>array['tagging_v1','evidence',t.slug,'fingerprint']=a.evidence->>'fingerprint')
              when 'organization' then exists (select from public.organizations o where o.id=s.entity_id and t.slug=any(o.tags)
                and o.enrichment_status#>>array['tagging_v1','evidence',t.slug,'fingerprint']=a.evidence->>'fingerprint')
              else false end
        )))
    order by s.id limit 300 for update of s skip locked
  ), retired as (
    update public.tag_suggestions s set status='superseded',reviewed_at=now(),
      reason=case when c.place then 'Place reference cannot be assigned as a content tag'
        else 'Already assigned with matching structured evidence' end,
      metadata=coalesce(s.metadata,'{}') || jsonb_build_object('review_resolution',
        jsonb_build_object('policy',case when c.place then 'place_reference:v1' else 'already_assigned:v1' end,
          'at',now(),'human_reviewed',false))
    from candidates c where s.id=c.id and s.status='pending'
    returning s.id
  ), closed as (
    update public.admin_review_cases c set active=false,updated_at=now() from retired r
    where c.active and c.family='record' and c.case_key='tags:'||r.id
      and c.item->>'queue_type'='tags' and c.item->>'id'=r.id::text
      and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
  )
  select count(*)::integer from retired
$fn$;
revoke all on function api_private.retire_redundant_entity_tags() from public,anon,authenticated;

-- Filter before LIMIT so locations cannot consume the catalogue batch.
do $patch$
declare
  producer text:=pg_get_functiondef('api_private.run_entity_tag_field_backfill(integer)'::regprocedure);
  sweep text:=pg_get_functiondef('api_private.run_entity_tag_machine_verdicts(integer)'::regprocedure);
  candidate text:='join public.unified_tags t on t.id = l.tag_id and t.status = ''active'' and t.merged_into_id is null';
  result text:='return jsonb_build_object(''applied'', v_applied, ''rejected'', v_rejected, ''failed'', v_failed);';
begin
  if array_length(string_to_array(producer,candidate),1)<>2 or array_length(string_to_array(sweep,result),1)<>2 then
    raise exception 'Entity tag routines changed, inspect before patching';
  end if;
  execute replace(producer,candidate,candidate||' and t.entity_kind <> ''place''');
  execute replace(sweep,result,'return jsonb_build_object(''superseded'', api_private.retire_redundant_entity_tags()) || '||substr(result,8));
end
$patch$;

select api_private.retire_redundant_entity_tags();
