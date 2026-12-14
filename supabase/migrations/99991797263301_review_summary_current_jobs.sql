-- Reuse the already-joined current jobs instead of scanning their history again for escalation IDs.
set local lock_timeout='5s';
do $view$
declare d text; anchor text:='FROM admin_review_cases c';
begin
 d:=pg_get_viewdef('public.admin_review_case_worklist'::regclass,true);
 if position(anchor in d)=0 then anchor:='FROM public.admin_review_cases c';end if;
 if position(anchor in d)=0 or position('read_escalated' in d)>0 then raise exception 'Review worklist shape changed';end if;
 execute 'create or replace view public.admin_review_case_worklist as '||replace(d,anchor,
  $expr$, (api_private.review_job_needs_input(a.status,a.attempts,a.outcome)
   or coalesce(a.case_id is null and j.fingerprint=c.fingerprint and j.status='blocked' and j.attempts>=3,false)) read_escalated
   $expr$||anchor);
end $view$;
do $summary$
declare d text;
begin
 d:=pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure);
 if position('w.id=any(v_escalated)' in d)=0 then raise exception 'Review summary escalation changed';end if;
 d:=replace(d,' v_escalated := api_private.admin_review_escalated_case_ids();','');
 execute replace(d,'w.id=any(v_escalated)','w.read_escalated');
end $summary$;

