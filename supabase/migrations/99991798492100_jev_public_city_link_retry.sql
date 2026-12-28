-- Explicitly retry one previously blocked public venue city-link research
-- job when the exact receipt is newly available. The native review ID is
-- not the automation case ID. No run/decision/publication is performed here.
create or replace function api_private.jev_public_city_link_retry_context(p_review_id uuid,p_native_evidence text,p_lock boolean default false)
returns jsonb language plpgsql set search_path='' as $fn$
declare c public.admin_review_cases;q public.review_queue;v public.venues;j public.admin_review_automation_jobs;
 receipt jsonb;retry_key text;proof text;case_count integer;
begin
 if auth.uid() is null or public.has_role_jwt('admin'::public.app_role) is distinct from true then
  raise exception 'Admin account required' using errcode='42501';end if;
 if p_native_evidence is null or p_native_evidence !~ '^[a-f0-9]{32}$' then return null;end if;
 if not exists(select 1 from public.admin_automations where slug='review_jev' and enabled) then return null;end if;
 select count(*) into case_count from public.admin_review_cases x where x.active
  and x.review_queue_type='general-review' and x.item->>'id'=p_review_id::text;
 if case_count<>1 then return null;end if;
 select * into c from public.admin_review_cases x where x.active
  and x.review_queue_type='general-review' and x.item->>'id'=p_review_id::text;
 if not found or c.review_member_count is distinct from 1 or c.item#>>'{meta,review_type}' is distinct from 'city_link_conflict'
   or c.item#>>'{meta,details,evidence}' is distinct from p_native_evidence
   or public.review_case_can_read(c.required_role) is distinct from true then return null;end if;
 if p_lock then
  select * into c from public.admin_review_cases x where x.id=c.id and x.active for update nowait;
  if not found or c.review_queue_type is distinct from 'general-review' or c.item->>'id' is distinct from p_review_id::text
    or c.review_member_count is distinct from 1 or c.item#>>'{meta,review_type}' is distinct from 'city_link_conflict'
    or c.item#>>'{meta,details,evidence}' is distinct from p_native_evidence
    or public.review_case_can_read(c.required_role) is distinct from true then return null;end if;
 end if;
 if p_lock then
  select * into q from public.review_queue where id=p_review_id for update nowait;
 else select * into q from public.review_queue where id=p_review_id;end if;
 if not found or q.entity_type is distinct from 'venue' or q.review_type is distinct from 'city_link_conflict'
   or q.status is distinct from 'pending' or q.details->>'evidence' is distinct from p_native_evidence then return null;end if;
 if p_lock then
  select * into v from public.venues where id=q.entity_id for update nowait;
 else select * into v from public.venues where id=q.entity_id;end if;
 if not found or api_private.jev_public_city_link_blocked(c,to_jsonb(q),to_jsonb(v)) is distinct from false then return null;end if;
 receipt:=api_private.jev_public_city_link_receipt(q.id,v.id,p_lock);
 if receipt is null or receipt->>'review_evidence' is distinct from p_native_evidence then return null;end if;
 if p_lock then
  select * into j from public.admin_review_automation_jobs where case_id=c.id for update nowait;
 else select * into j from public.admin_review_automation_jobs where case_id=c.id;end if;
 if not found or j.fingerprint is distinct from c.fingerprint or j.policy_version is distinct from 'jev-review-v1'
   or j.status is distinct from 'blocked' or j.outcome->>'reason' is distinct from 'missing_source_url'
   or j.lease_token is not null or j.lease_expires_at is not null then return null;end if;
 retry_key:=md5(jsonb_build_array(c.id,c.fingerprint,p_native_evidence,receipt->>'receipt_id',
  receipt->>'payload_hash',receipt->>'record_updated_at')::text);
 -- Per exact evidence version, one explicit retry. Job timestamps/attempts
 -- cannot create a repeated retry loop for the same input.
 if exists(select 1 from public.admin_review_repairs a where a.entity_type='review_case' and a.entity_id=c.id
  and a.reason='jev_public_city_link_retry:v1' and a.next_value->>'retry_key'=retry_key) then return null;end if;
 proof:=md5(jsonb_build_array(retry_key,j.updated_at,j.attempts,j.outcome)::text);
 return jsonb_build_object('review_id',q.id,'native_evidence',p_native_evidence,'case_id',c.id,'case_fingerprint',c.fingerprint,
  'proof',proof,'retry_key',retry_key,'source_url',receipt->>'source_url','receipt_id',receipt->>'receipt_id',
  'receipt_hash',receipt->>'payload_hash','record_updated_at',receipt->>'record_updated_at');
end;
$fn$;
revoke all on function api_private.jev_public_city_link_retry_context(uuid,text,boolean) from public,anon,authenticated,service_role;
create or replace function public.get_jev_public_city_link_retry_context(p_review_id uuid,p_native_evidence text)
returns jsonb language sql security definer set search_path='' as $fn$
 select api_private.jev_public_city_link_retry_context(p_review_id,p_native_evidence,false)
$fn$;
revoke all on function public.get_jev_public_city_link_retry_context(uuid,text) from public,anon;
grant execute on function public.get_jev_public_city_link_retry_context(uuid,text) to authenticated;

create or replace function api_private.queue_jev_public_city_link_retry(p_review_id uuid,p_native_evidence text,p_case_id uuid,
 p_case_fingerprint text,p_proof text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare ctx jsonb;old_job public.admin_review_automation_jobs;new_job public.admin_review_automation_jobs;
begin
 ctx:=api_private.jev_public_city_link_retry_context(p_review_id,p_native_evidence,true);
 if ctx is null or ctx->>'case_id' is distinct from p_case_id::text or ctx->>'case_fingerprint' is distinct from p_case_fingerprint
  or ctx->>'proof' is distinct from p_proof then raise exception 'Review or source evidence changed; reload before retrying.' using errcode='PT409';end if;
 select * into strict old_job from public.admin_review_automation_jobs where case_id=p_case_id;
 -- Preserve attempts, outcome, fingerprint, policy and the existing claim/
 -- lease/budget machinery. Do not call the worker or act on a review decision.
 update public.admin_review_automation_jobs set status='queued',next_attempt_at=now(),updated_at=now()
 where case_id=p_case_id and fingerprint=p_case_fingerprint and status='blocked'
  and outcome->>'reason'='missing_source_url' and lease_token is null and lease_expires_at is null
 returning * into new_job;
 if not found or new_job.status is distinct from 'queued' or
  (to_jsonb(new_job)-array['status','next_attempt_at','updated_at']) is distinct from
  (to_jsonb(old_job)-array['status','next_attempt_at','updated_at']) then
  raise exception 'Research job changed; no retry was queued.' using errcode='PT409';end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('review_case',p_case_id,'jev_public_city_link_retry:v1',
  jsonb_build_object('status',old_job.status,'attempts',old_job.attempts,'reason',old_job.outcome->>'reason',
   'outcome_hash',md5(old_job.outcome::text),'case_fingerprint',old_job.fingerprint),
  jsonb_build_object('status',new_job.status,'attempts',new_job.attempts,'review_id',p_review_id,
   'native_evidence',p_native_evidence,'case_fingerprint',new_job.fingerprint,
   'retry_key',ctx->>'retry_key','receipt_id',ctx->>'receipt_id','receipt_hash',ctx->>'receipt_hash','actor',auth.uid()));
 return jsonb_build_object('queued',true,'case_id',p_case_id);
exception when lock_not_available then
 raise exception 'Review is being updated; reload before retrying.' using errcode='PT409';
end;
$fn$;
revoke all on function api_private.queue_jev_public_city_link_retry(uuid,text,uuid,text,text) from public,anon,authenticated,service_role;
create or replace function public.queue_jev_public_city_link_retry(p_review_id uuid,p_native_evidence text,p_case_id uuid,
 p_case_fingerprint text,p_proof text)
returns jsonb language sql security definer set search_path='' as $fn$
 select api_private.queue_jev_public_city_link_retry(p_review_id,p_native_evidence,p_case_id,p_case_fingerprint,p_proof)
$fn$;
revoke all on function public.queue_jev_public_city_link_retry(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.queue_jev_public_city_link_retry(uuid,text,uuid,text,text) to authenticated;
