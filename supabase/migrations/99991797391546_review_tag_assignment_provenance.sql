-- A native rebuild must retain evidence-backed machine provenance when no new
-- evidence exists for an unchanged tag. Exact assignment guards stay enabled.
do $provenance$
declare original text;clean text;needle text:='assignment_source=excluded.assignment_source,assignment_context=';
begin
 select pg_get_functiondef('api_private.entity_tags_after_write()'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.entity_tags_after_write()'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,needle,'')))/length(needle)<>1
 then raise exception 'Native tag provenance assignment changed; inspect before patching';end if;
 execute replace(original,needle,
  'assignment_source=case when unified_tag_assignments.assignment_source=''jev-review-v1'' '
  'and excluded.assignment_source=''legacy'' then unified_tag_assignments.assignment_source '
  'else excluded.assignment_source end,assignment_context=');
end $provenance$;

-- Requeue affected pending proposals for fresh checks; never replay old answers.
with eligible as materialized (
 select j.case_id,to_jsonb(j) before_job from public.admin_review_automation_jobs j
 join public.admin_review_cases c on c.id=j.case_id and c.active and c.fingerprint=j.fingerprint
 where j.status='blocked' and c.item->>'queue_type'='tags'
  and j.review_block_reason='application_guard: Native tag writer changed unrelated assignments'
  and exists(select 1 from public.admin_automations where slug='review_jev' and enabled)
  and api_private.jev_context(c.id,false)->>'blocker' is null
 order by j.case_id limit 100 for update of j skip locked
), changed as (
 update public.admin_review_automation_jobs j set status='queued',next_attempt_at=now(),lease_token=null,lease_expires_at=null,
  outcome=jsonb_build_object('reason','policy_changed','retry_policy','tag_assignment_provenance:v1','previous_outcome',j.outcome),updated_at=now()
 from eligible old where j.case_id=old.case_id returning j.case_id,old.before_job,to_jsonb(j) after_job
)
insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 select 'review_automation_job',case_id,'tag_assignment_provenance_retry:v1',before_job,after_job from changed;
