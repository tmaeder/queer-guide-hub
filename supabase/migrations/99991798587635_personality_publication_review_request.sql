-- Private, single-record staff request for normal personality publication review.
-- The existing derived queue reads needs_attention; no synthetic proposed field.
-- Does not verify sources or change editorial/publication/SEO/image status.
set local lock_timeout = '15s';

-- Wikidata status is now an exact request eligibility input; invalidate an
-- earlier selection after status changes even when the old value is restored.
-- Keep attention changes independent of the receipt version.
create trigger personality_request_wikidata_version_update
  after update on public.personalities for each row
  when (old.wikidata_status is distinct from new.wikidata_status)
  execute function api_private.advance_personality_manual_receipt_version();

create function api_private.personality_publication_request_snapshot(
  p_personality_id uuid, p_write_lock boolean
)
returns jsonb language plpgsql set search_path = ''
as $function$
declare
  r public.personalities%rowtype;
  v_record jsonb;
  v_version text;
  v_case uuid;
  v_state text := 'eligible';
  v_fingerprint text;
begin
  if p_write_lock then
    select * into r from public.personalities where id=p_personality_id for update;
  else
    select * into r from public.personalities where id=p_personality_id for share;
  end if;
  if not found or r.visibility is distinct from 'private'
    or coalesce(r.review_status,'') not in ('pending','approved','manually_verified')
    or r.verification_status is distinct from 'pending'
    or r.duplicate_of_id is not null or r.is_adult is distinct from false
    or r.sanctions_status is not null
    or r.wikidata_status is distinct from 'resolved'
    or coalesce(r.wikidata_qid,'') !~ '^Q[1-9][0-9]*$'
    or coalesce(r.enrichment_status->'personhood'->>'verdict','person') <> 'person'
    or nullif(btrim(r.name),'') is null
    or nullif(btrim(r.profession),'') is null
    or coalesce(r.lgbti_connection,'') not in ('community_member','activist','ally','representation')
    or nullif(btrim(r.lgbti_details),'') is null
    or coalesce(nullif(btrim(r.description),''), nullif(btrim(r.bio),'')) is null
    or exists (select 1 from public.entity_review_queue q
          where q.entity_type='personality' and q.entity_id=r.id and q.status='rejected')
    or exists (select 1 from public.admin_review_decisions d
          where d.queue_key='personality-publication' and d.item_id=r.id)
    or exists (select 1 from public.admin_review_cases c
          where c.review_queue_type='personality-publication'
            and c.item->>'entity_id'=r.id::text and not c.active)
    or r.needs_attention is null then
    return jsonb_build_object('state','unavailable');
  end if;

  select c.id into v_case from public.admin_review_cases c
    where c.review_queue_type='personality-publication' and c.active
      and c.item->>'entity_id'=r.id::text
    order by c.id limit 1;
  if r.needs_attention or v_case is not null or exists (
    select 1 from public.entity_review_queue q
    where q.entity_type='personality' and q.entity_id=r.id and q.status='open'
  ) then
    v_state := 'already_queued';
  elsif exists (select 1 from public.cms_audit_log a
    where a.source_table='personalities' and a.source_id=r.id
      and a.action='personality_publication_review_requested') then
    -- A cleared/withdrawn request must not be reopened through this intake.
    return jsonb_build_object('state','unavailable');
  end if;

  select coalesce((select version::text
    from api_private.personality_manual_receipt_versions where personality_id=r.id),'0')
    into v_version;
  -- All saved columns matter to a publication review. Exclude only its own
  -- intake flag and timestamp so exact retries remain idempotent.
  v_fingerprint := encode(sha256(convert_to(jsonb_build_array(
    to_jsonb(r)-'needs_attention'-'updated_at',v_version
  )::text,'UTF8')),'hex');
  -- Only the saved field values needed to ensure the displayed editor is the
  -- same record are returned. No raw notes, sources or reviewer data.
  v_record := jsonb_build_object('id',r.id,'name',r.name,'wikidata_qid',r.wikidata_qid,
    'wikidata_status',r.wikidata_status,'visibility',r.visibility,
    'review_status',r.review_status,'verification_status',r.verification_status,
    'description',r.description,'bio',r.bio,'profession',r.profession,
    'lgbti_connection',r.lgbti_connection,'lgbti_details',r.lgbti_details,
    'pronouns',r.pronouns,'birth_date',r.birth_date);
  return jsonb_build_object('state',v_state,'record',v_record,
    'fingerprint',v_fingerprint,'case_id',v_case);
end;
$function$;

create function api_private.get_personality_publication_review_request(p_personality_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
begin
  perform api_private.personality_manual_receipt_staff();
  return api_private.personality_publication_request_snapshot(p_personality_id,false);
end;
$function$;

create function api_private.request_personality_publication_review(
  p_personality_id uuid, p_expected_fingerprint text, p_confirmed boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid;
  v_snapshot jsonb;
  v_result jsonb;
  v_before public.personalities%rowtype;
  v_after public.personalities%rowtype;
begin
  v_actor := api_private.personality_manual_receipt_staff();
  if p_confirmed is distinct from true then
    raise exception 'Confirm this single saved profile is a public person with no unresolved hold'
      using errcode='22023';
  end if;
  -- Serialize the small, global pilot throughput as well as per-row requests.
  -- No bulk endpoint. Increase only after measured source-review throughput.
  perform pg_advisory_xact_lock(183017,71400);
  v_snapshot := api_private.personality_publication_request_snapshot(p_personality_id,true);
  if v_snapshot->>'state'='unavailable' then
    raise exception 'Publication review request unavailable for this record' using errcode='22023';
  end if;
  if p_expected_fingerprint is distinct from v_snapshot->>'fingerprint' then
    raise exception 'Saved profile changed; reload before requesting review' using errcode='22023';
  end if;
  if v_snapshot->>'state'='already_queued' then
    return jsonb_build_object('state','already_queued','case_id',v_snapshot->'case_id');
  end if;
  if (select count(*) from (
    select 1 from public.cms_audit_log a
    where a.action='personality_publication_review_requested'
      and a.timestamp >= now()-interval '24 hours' limit 5
  ) pilot) >= 5 then
    raise exception 'Publication review pilot is limited to five new requests per 24 hours'
      using errcode='22023';
  end if;

  select * into strict v_before from public.personalities where id=p_personality_id;
  -- Existing triggers can normalize unrelated values on every UPDATE. Never
  -- silently accept such a side effect; rollback the entire audited action.
  update public.personalities set needs_attention=true
    where id=p_personality_id and needs_attention=false returning * into strict v_after;
  select * into strict v_after from public.personalities where id=p_personality_id;
  if v_after.needs_attention is distinct from true
    or (to_jsonb(v_before)-'needs_attention'-'updated_at')
       is distinct from (to_jsonb(v_after)-'needs_attention'-'updated_at') then
    raise exception 'Unexpected profile change; review request rolled back' using errcode='22023';
  end if;

  insert into public.cms_audit_log(source_table,source_id,action,actor_id,metadata)
  values ('personalities',p_personality_id,'personality_publication_review_requested',v_actor,
    jsonb_build_object('event','publication_review_intake','state','requested',
      'fingerprint',p_expected_fingerprint));
  -- Native mark_review_inbox_dirty schedules the existing reconciler.
  v_result := api_private.personality_publication_request_snapshot(p_personality_id,true);
  if v_result->>'state' is distinct from 'already_queued' then
    raise exception 'Review request did not reach native queue source' using errcode='22023';
  end if;
  return jsonb_build_object('state','requested','case_id',v_result->'case_id');
end;
$function$;

create function public.get_personality_publication_review_request(p_personality_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $function$
  select api_private.get_personality_publication_review_request($1);
$function$;

create function public.request_personality_publication_review(
  p_personality_id uuid, p_expected_fingerprint text, p_confirmed boolean
)
returns jsonb language sql security invoker set search_path = ''
as $function$
  select api_private.request_personality_publication_review($1,$2,$3);
$function$;

revoke all on function api_private.personality_publication_request_snapshot(uuid,boolean),
  api_private.get_personality_publication_review_request(uuid),
  public.get_personality_publication_review_request(uuid),
  api_private.request_personality_publication_review(uuid,text,boolean),
  public.request_personality_publication_review(uuid,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function api_private.get_personality_publication_review_request(uuid),
  public.get_personality_publication_review_request(uuid),
  api_private.request_personality_publication_review(uuid,text,boolean),
  public.request_personality_publication_review(uuid,text,boolean)
  to authenticated;

