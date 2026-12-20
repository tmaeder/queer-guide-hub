-- Apply dated publisher evidence through the existing completed-event review.
do $evidence$
declare
  definition text:=pg_get_functiondef('api_private.completed_publisher_tag_followup_decisions()'::regprocedure);
  anchor constant text:='  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt,publisher_url)';
  proposal_ids constant uuid[]:=array[
    '2b2b4d4f-5a10-4614-ae39-25b66d17a143'::uuid,
    '601418f3-87db-4fed-a502-cdb271c3ad65'::uuid,
    'ba466da2-86dc-4615-9bfa-d61e521645cf'::uuid,
    'ec33517e-502a-4845-b236-cb488569dad0'::uuid
  ];
  proposal uuid;
  scan jsonb;
begin
  if strpos(definition,anchor)=0 then raise exception 'Publisher decision ledger changed'; end if;
  if exists(select 1 from api_private.completed_publisher_tag_decisions() where proposal_id=any(proposal_ids)) then
    raise exception 'Publisher decision already registered';
  end if;
  execute replace(definition,anchor,','||E'\n'||$facts$
    ('2b2b4d4f-5a10-4614-ae39-25b66d17a143', 'a6b131dc-5286-4ad9-9ea2-34db58ba5cbc', 'drag', '1e098c5f25a22622034c5cbe33a23ab1', 'approve', 'program', 'publisher-capture', 'The organiser describes a drag brunch hosted by Mandy Mango and an all-Asian-American cast of drag performers.', 'https://phillygaycalendar.com/events/queens-giving-rooted-together-in-joy-2/'),
    ('601418f3-87db-4fed-a502-cdb271c3ad65', 'a73a7f25-acf9-4a78-830e-7d43679fd70b', 'drag', '656ffcdc9daca5d41893db8ec93f3695', 'approve', 'program', 'publisher-capture', 'The dated programme names Drag-O-Ween on October 30, hosted by the EGO Girls with Lili Whiteass, Complete Destruction and Ari Ola.', null),
    ('ba466da2-86dc-4615-9bfa-d61e521645cf', 'd1372ab9-0e99-4488-bda3-d1c34ddc9909', 'drag', 'b140463220835d84574ba8b238bd8b07', 'approve', 'program', 'publisher-capture', 'The listing describes a weekly drag show at Beaux hosted by Au Jus, with performances by Milk Queen and the listed cast.', 'https://castrogaynightlife.wordpress.com/big-top-sundays/'),
    ('ec33517e-502a-4845-b236-cb488569dad0', 'a6d67f42-4fa3-4eb0-9600-251bf0040246', 'drag', 'b6bba3f1d9d6558bbc56a821ea532ffc', 'approve', 'program', 'publisher-capture', 'The dated programme lists the Miss B*tchburgh drag competition, a drag host line-up, and additional drag performances.', null)
$facts$||anchor);

  scan:=api_private.resolve_completed_publisher_tag_reviews(4,false,
    array(select d.proposal_id from api_private.completed_publisher_tag_decisions() d where d.proposal_id<>all(proposal_ids)));
  if jsonb_array_length(coalesce(scan->'failures','[]'))<>0 then
    raise exception 'Publisher programme review failed: %',scan;
  end if;

  foreach proposal in array proposal_ids loop
    if exists(select 1 from public.tag_suggestions s where s.id=proposal and s.status='pending')
      and not exists(select 1 from public.admin_review_cases c where c.case_key='tags:'||proposal and c.active)
    then
      perform api_private.apply_source_reviewed_tag(proposal,'dc1994f9-0b70-4ea9-9706-c171ebb070b0',
        'Publisher copy documents the drag programme and named performers.',true);
    end if;
  end loop;
end $evidence$;

-- These public listings describe training or festivals at Terra Rosa.
-- Remove the unreviewed Retreat label from both mirrors and close its proposal.
do $retreat$
declare
  item record;
  proposal public.tag_suggestions;
  event_before public.events;
  event_after public.events;
  assignment public.unified_tag_assignments;
  review_case public.admin_review_cases;
  other_assignments jsonb;
  prior_sync text:=coalesce(current_setting('app.entity_tag_sync',true),'');
  evidence jsonb;
  flags constant text[]:=array['manual_hold','manual_review_required','requires_confirm','force_review',
    'human_reviewed','governance_resolution','hard_blocker'];
begin
  for item in select v.proposal_id::uuid,v.event_id::uuid,v.assignment_id::uuid,v.copy_hash,v.source_url,v.reason
  from (values
    ('31669ef7-9aa9-417e-b285-a3bbcb8d6d84', '63d8a829-80eb-4f2c-b798-7c9a5fa7ec9e', '3b4fed30-914c-4573-8bfb-407c4ae91c77', 'dcbfc62628967448f47f44d3e449d8a6', 'https://terrarosa.org/naked', 'Publisher lists a multi-day festival hosted at Terra Rosa.'),
    ('376566d3-909e-422c-bdd6-9b6daeb042b5', 'ec30b4c7-d13f-4374-b2ab-3021e4bd7bed', 'ed6f1235-cbb4-4acd-94de-2827b98a4885', '3fa969429457beef8b9136d94fef6bb6', 'https://terrarosa.org/glide-bodywork-course', 'Publisher lists a six-day professional training hosted at a retreat centre.'),
    ('55225887-3cff-48da-bebd-c84b302e701e', '505f1a9a-60aa-401d-aa2c-8649f1e29d6c', '3887dd31-d8a2-48b5-a029-188ca15b5bb9', 'b63b175c7b87e11928ae4a937391578f', 'https://terrarosa.org/pluma', 'Publisher lists a multi-day festival hosted at Terra Rosa.'),
    ('aae4ad56-14f2-4e62-b566-e49c341cfb9b', 'ef2c1608-246e-4674-8343-4a539f0aad19', '461bbe3e-cb57-44e6-9c67-12ca3403f94a', '3fa969429457beef8b9136d94fef6bb6', 'https://terrarosa.org/glide-bodywork-course', 'Publisher lists a six-day professional training hosted at a retreat centre.'),
    ('cd2e0203-3537-4c86-ad23-14a0b9f00f8b', 'e8540145-ba65-492a-ad00-cb691e407583', 'dd99dd19-a046-49f7-abc0-8f945a0285dd', 'b64d7e5e301e4f5ba2860b96372c07ef', 'https://terrarosa.org/woofwood', 'Publisher lists a multi-day festival hosted at Terra Rosa.')
  ) v(proposal_id,event_id,assignment_id,copy_hash,source_url,reason)
  loop
    if not exists(select 1 from public.tag_suggestions s where s.id=item.proposal_id and s.status='pending') then continue; end if;
    if not pg_try_advisory_xact_lock(hashtextextended('tags:'||item.proposal_id,0)) then
      raise exception 'Retreat review is locked: %',item.proposal_id;
    end if;

    select * into strict review_case from public.admin_review_cases c
    where c.active and c.case_key='tags:'||item.proposal_id and c.family='record'
      and c.item->>'id'=item.proposal_id::text and c.item->>'queue_type'='tags'
      and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
      and c.members#>>'{0,id}'=item.proposal_id::text and c.members#>>'{0,queue_type}'='tags'
    for update;

    if coalesce(review_case.item->'meta','{}') ?| flags or coalesce(review_case.item->'risk_flags','{}') ?| flags
      or review_case.item ?| flags or coalesce(review_case.members->0->'meta','{}') ?| flags
      or coalesce(review_case.members->0->'risk_flags','{}') ?| flags or (review_case.members->0) ?| flags
      or exists(select 1 from public.admin_review_automation_jobs j where j.case_id=review_case.id
        and j.status='running' and j.lease_expires_at>now())
      or api_private.tag_review_automation_context(item.proposal_id,true,true)->>'blocker' is not null
    then raise exception 'Retreat review is protected: %',item.proposal_id; end if;

    select * into strict proposal from public.tag_suggestions s where s.id=item.proposal_id and s.entity_id=item.event_id
      and s.tag_id=public.resolve_entity_tag('retreat') and s.metadata->>'origin'='imported-tag'
      and s.metadata->>'source_url'=item.source_url;
    select * into strict event_before from public.events e where e.id=item.event_id and 'retreat'=any(e.tags)
      and md5(jsonb_build_array(e.title,e.description,item.source_url)::text)=item.copy_hash
    for update;
    select * into strict assignment from public.unified_tag_assignments a where a.id=item.assignment_id
      and a.entity_type='event' and a.entity_id=event_before.id and a.tag_id=proposal.tag_id
      and a.assignment_source='legacy' and a.reviewed_at is null and a.evidence is null
    for update;

    select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]') into other_assignments
    from public.unified_tag_assignments a where a.entity_id=event_before.id
      and a.entity_type in ('event','events') and a.id<>assignment.id;

    perform set_config('app.entity_tag_sync','on',true);
    update public.events set tags=array_remove(tags,'retreat') where id=event_before.id returning * into strict event_after;
    delete from public.unified_tag_assignments where id=assignment.id;
    perform set_config('app.entity_tag_sync',prior_sync,true);
    if event_after.tags is distinct from array_remove(event_before.tags,'retreat')
      or to_jsonb(event_after)-array['tags','updated_at'] is distinct from to_jsonb(event_before)-array['tags','updated_at']
      or other_assignments is distinct from (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')
        from public.unified_tag_assignments a where a.entity_id=event_before.id and a.entity_type in ('event','events'))
    then raise exception 'Retreat removal changed other event data: %',event_before.id; end if;

    evidence:=jsonb_build_object('policy','catalogue_publisher_tag:v1','verdict','supersede',
      'basis','venue-context','source_url',item.source_url,'copy_hash',item.copy_hash,
      'human_reviewed',false,'note',item.reason,'at',now());
    update public.tag_suggestions set status='superseded',reviewed_at=now(),
      metadata=coalesce(metadata,'{}')||jsonb_build_object('review_resolution',evidence)
      where id=proposal.id;
    update public.admin_review_cases set active=false,updated_at=now() where id=review_case.id;
    update api_private.catalogue_tag_checks set linked_tags=array_remove(linked_tags,proposal.tag_id)
      where content_type='event' and entity_id=event_before.id and linked_tags @> array[proposal.tag_id];
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('event',event_before.id,'catalogue_publisher_tag_incidental:v1',
      jsonb_build_object('tags',event_before.tags,'assignment',to_jsonb(assignment)),
      jsonb_build_object('tags',event_after.tags,'proposal_id',proposal.id,'publisher_review',evidence));
  end loop;
end $retreat$;
