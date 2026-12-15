-- Persist a human event-source check without accepting stale or unavailable evidence.
set local lock_timeout='5s';
create or replace function api_private.confirm_review_event_liveness(p_issue_id uuid,p_updated_at timestamptz)
returns void language plpgsql security definer set search_path='' as $confirm$
declare issue public.event_quality_issues; event public.events; checked_at timestamptz;
begin
 perform public.assert_admin_or_internal();
 select * into issue from public.event_quality_issues where id=p_issue_id and status='open' for update;
 if not found then raise exception 'Open event finding unavailable'; end if;
 if issue.issue_code is distinct from 'LIVENESS_STALE' then return; end if;
 select * into event from public.events where id=issue.event_id for update;
 if not found or p_updated_at is null or event.updated_at is distinct from p_updated_at then
  raise exception 'Event changed. Reload before confirming.' using errcode='40001'; end if;
 if event.duplicate_of_id is not null or coalesce(event.status,'active')<>'active'
  or coalesce(event.end_date,event.start_date) is null or coalesce(event.end_date,event.start_date)<now() then
  raise exception 'Event is no longer an upcoming active occurrence. Refresh this finding.'; end if;
 if not (coalesce(event.website,'') ~ '^https?://[^[:space:]]+$' or coalesce(event.ticket_url,'') ~ '^https?://[^[:space:]]+$') then
  raise exception 'Add a valid event source before confirming.'; end if;
 checked_at:=clock_timestamp();
 update public.events set liveness_status='live',last_verified_at=checked_at,updated_at=checked_at where id=event.id;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('event',event.id,'human_event_liveness_confirmed',
  jsonb_build_object('liveness_status',event.liveness_status,'last_verified_at',event.last_verified_at,'updated_at',event.updated_at),
  jsonb_build_object('liveness_status','live','last_verified_at',checked_at,'issue_id',issue.id,'actor_id',auth.uid(),
   'website',event.website,'ticket_url',event.ticket_url));
end $confirm$;
revoke all on function api_private.confirm_review_event_liveness(uuid,timestamptz) from public,anon,authenticated;

do $wire$
declare definition text; anchor text:=$anchor$perform public.decide_event_quality_issue(p_item_id,case when p_action='approve' then 'resolved' else 'accepted' end,p_notes);$anchor$;
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position('perform api_private.confirm_review_event_liveness(' in definition)>0 then return; end if;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then
  raise exception 'Event quality review action contract changed'; end if;
 execute replace(definition,anchor,$replacement$if p_action='approve' then
     perform api_private.confirm_review_event_liveness(p_item_id,nullif(p_payload->>'expected_updated_at','')::timestamptz);
    end if;
    $replacement$||anchor);
end $wire$;
