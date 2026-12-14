-- Owner connection; fixture cases, leases and claims are rolled back.
begin;
set local statement_timeout='90s';
do $test$
declare permanent uuid:=gen_random_uuid(); transient uuid:=gen_random_uuid(); stale uuid:=gen_random_uuid();
 i uuid; payload jsonb; escalated uuid[]; claimed jsonb;
begin
 assert api_private.review_job_needs_input('blocked',1,'{"reason":"missing_action_candidate"}');
 assert api_private.review_job_needs_input('blocked',1,'{"reason":"source_not_authorized"}');
 assert not api_private.review_job_needs_input('blocked',2,'{"reason":"source_unavailable"}');
 assert api_private.review_job_needs_input('blocked',3,'{"reason":"source_unavailable"}');
 assert not api_private.review_job_needs_input('retry',30,'{"reason":"budget_deferred"}');
 assert not api_private.review_job_needs_input('applied',30,'{}');
 assert not api_private.review_job_needs_input(null,null,null);
 foreach i in array array[permanent,transient,stale] loop
  payload:=jsonb_build_object('id',i,'queue_type','general-review','title','Review retry fixture',
   'entity_id',i,'entity_table','events','risk','integrity','sla_hours',72,'meta','{}'::jsonb);
  insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,created_at)
   values(i,'retry-fixture:'||i,'record','ready','admin',payload,jsonb_build_array(payload),'current',now());
 end loop;
 insert into public.admin_review_automation_jobs(case_id,fingerprint,status,attempts,next_attempt_at,outcome)
 values(permanent,'current','blocked',1,now()-interval '1 day','{"reason":"missing_source_url"}'),
  (transient,'current','blocked',2,now()-interval '1 day','{"reason":"source_unavailable"}'),
  (stale,'old','blocked',50,now()-interval '1 day','{"reason":"missing_source_url"}');
 escalated:=api_private.admin_review_escalated_case_ids();
 assert permanent=any(escalated), 'Permanent blocker missing from Needs you';
 assert not transient=any(escalated), 'Transient failure escalated before retry budget';
 assert not stale=any(escalated), 'Old fingerprint wrongly escalated';
 claimed:=public.claim_jev_review_jobs(16);
 assert not exists(select 1 from jsonb_array_elements(claimed) j where j->>'case_id'=permanent::text),
  'Permanent blocker reclaimed without new evidence';
 assert exists(select 1 from jsonb_array_elements(claimed) j where j->>'case_id'=transient::text),
  'Recoverable failure starved';
 assert exists(select 1 from jsonb_array_elements(claimed) j where j->>'case_id'=stale::text),
  'Changed evidence did not reset stopped work';
end $test$;
rollback;
