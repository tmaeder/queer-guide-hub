-- 99991797326129_review_approval_threshold_seventy

-- Owner policy: routine approvals require strictly more than 70 percent.
-- Existing source, identity, permission and protected-field gates still apply.
set local lock_timeout='5s';

do $legacy_thresholds$
declare r record;definition text;updated text;
 batchable_gate text:=$a$AND (g.batchable OR (q.entity_type, q.field) = ('city', 'safety_notes'))$a$;
 risk_check text:='v_confirm := public._review_risk_blocked(r.entity_type, r.field, r.entity_id);';
begin
 for r in select * from (values
  ('public.run_review_queue_autoapprove(integer,numeric)',true),
  ('public.run_dedup_review_autoapprove(numeric,integer)',true),
  ('api_private.triage_bulk_approve_high_conf(numeric,text[],uuid,boolean)',true),
  ('public.triage_bulk_approve_high_conf(numeric,text[],uuid,boolean)',false)
 ) f(signature,has_comparison) loop
  definition:=regexp_replace(pg_get_functiondef(r.signature::regprocedure),'--[^'||chr(10)||']*','','g');
  if definition !~ 'p_min_confidence numeric DEFAULT [0-9.]+'
   or (r.has_comparison and definition !~ '>=[[:space:]]*p_min_confidence')
  then raise exception 'Auto-approval contract changed: %',r.signature;end if;
  updated:=regexp_replace(definition,'p_min_confidence numeric DEFAULT [0-9.]+','p_min_confidence numeric DEFAULT 0.70');
  updated:=regexp_replace(updated,'>=[[:space:]]*p_min_confidence','> p_min_confidence','g');
  updated:=replace(updated,'high-confidence approve (>= ','high-confidence approve (> ');
  updated:=replace(updated,$a$' >= ' || p_min_confidence$a$,$a$' > ' || p_min_confidence$a$);
  if r.signature='public.run_review_queue_autoapprove(integer,numeric)' then
   if position(batchable_gate in updated)=0 or position(risk_check in updated)=0
   then raise exception 'Field protection contract changed';end if;
   updated:=replace(updated,batchable_gate,'AND g.batchable');
   updated:=replace(updated,risk_check,risk_check||' IF v_confirm THEN CONTINUE; END IF;');
   updated:=replace(updated,$a$AND (q.entity_type, q.field) <> ('city', 'safety_notes')$a$,'');
  end if;
  execute updated;
 end loop;
end $legacy_thresholds$;

do $schedule$
declare r record;
begin
 for r in select jobname,schedule from cron.job where jobname='review_queue_autoapprove' loop
  perform cron.schedule(r.jobname,r.schedule,'SELECT public.run_review_queue_autoapprove(2000,0.70);');
 end loop;
end $schedule$;

create or replace function api_private.jev_description_translation_candidate(answers jsonb,threshold numeric)
returns text language plpgsql immutable set search_path='' as $fn$
declare name text;options text[];a jsonb;option text;total numeric;probability numeric;selected text;rejection_threshold numeric:=greatest(0.97,threshold);
begin
 if threshold not between 0.7 and 1 or threshold is null then return null;end if;
 foreach name in array array['translation_fidelity','translation_language','translation_scope'] loop
  options:=case name when 'translation_fidelity' then array['faithful','changed','unclear']
   when 'translation_language' then array['requested','different','unclear'] else array['descriptive','protected','unclear'] end;
  a:=answers->name;selected:=a->>'choice';
  if a->>'type' is distinct from 'choice' or not coalesce(selected=any(options),false)
   or jsonb_typeof(a->'confidence') is distinct from 'number' or (a->>'confidence')::numeric not between 0 and 1
   or jsonb_typeof(a->'probabilities') is distinct from 'object' then return null;end if;
  if (select count(*) from jsonb_object_keys(a->'probabilities'))<>3 then return null;end if;
  total:=0;
  foreach option in array options loop
   if jsonb_typeof(a#>array['probabilities',option]) is distinct from 'number' then return null;end if;
   probability:=(a#>>array['probabilities',option])::numeric;
   if probability not between 0 and 1 then return null;end if;
   total:=total+probability;
   if probability>(a#>>array['probabilities',selected])::numeric+0.000001 then return null;end if;
  end loop;
  if abs(total-1)>0.015001 then return null;end if;
 end loop;
 if answers#>>'{translation_scope,choice}'<>'descriptive' then return null;end if;
 if (answers#>>'{translation_scope,probabilities,descriptive}')::numeric>=rejection_threshold and (
  (answers#>>'{translation_fidelity,choice}'='changed' and (answers#>>'{translation_fidelity,probabilities,changed}')::numeric>=rejection_threshold)
  or (answers#>>'{translation_language,choice}'='different' and (answers#>>'{translation_language,probabilities,different}')::numeric>=rejection_threshold)) then return 'reject';end if;
 if answers#>>'{translation_fidelity,choice}'='faithful' and answers#>>'{translation_language,choice}'='requested'
  and least((answers#>>'{translation_scope,probabilities,descriptive}')::numeric,
   (answers#>>'{translation_fidelity,probabilities,faithful}')::numeric,
   (answers#>>'{translation_language,probabilities,requested}')::numeric)>=threshold
  and (threshold<>0.7 or least((answers#>>'{translation_scope,probabilities,descriptive}')::numeric,
   (answers#>>'{translation_fidelity,probabilities,faithful}')::numeric,
   (answers#>>'{translation_language,probabilities,requested}')::numeric)>threshold)
 then return 'approve_translation';end if;
 return null;
end $fn$;

do $finish$
declare definition text;anchor text:=$a$threshold:=case when c.item->>'risk'='safety' then 0.99 else 0.97 end;$a$;
 confidence_gate text:=$a$(a->>'confidence')::numeric<threshold$a$;
 probability_gate text:=$a$(a#>>array['probabilities',a->>'choice'])::numeric<threshold$a$;
begin
 definition:=regexp_replace(pg_get_functiondef('public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position(anchor in definition)=0 or position(confidence_gate in definition)=0 or position(probability_gate in definition)=0
 then raise exception 'Jev approval contract changed';end if;
 definition:=replace(definition,anchor,anchor||$a$
 if c.item->>'risk' is distinct from 'safety' and (
  jsonb_typeof(ctx#>'{related,translation_source}')='object'
  or exists(select 1 from jsonb_array_elements(ctx->'candidates') candidate
   where candidate->>'id'=p_result#>>'{evaluation,answers,decision,choice}' and candidate->>'action' in('approve','recheck')))
 then threshold:=0.7;end if;
 $a$);
 definition:=replace(definition,confidence_gate,'((threshold<>0.7 and '||confidence_gate||$a$) or (a->>'confidence')::numeric<0)$a$);
 definition:=replace(definition,$a$if k is null then raise exception 'No permitted candidate';end if;$a$,$a$
 if k is null then raise exception 'No permitted candidate';end if;
 if jsonb_typeof(ctx#>'{related,translation_source}')='object' and k->>'action'='reject'
 then threshold:=greatest(0.97,threshold);end if;
 p_result:=p_result||jsonb_build_object('decision_threshold',threshold,
  'decision_comparison',case when threshold=0.7 then '>' else '>=' end);
 $a$);
 execute replace(definition,probability_gate,'('||probability_gate||$a$ or (threshold=0.7 and (a#>>array['probabilities',a->>'choice'])::numeric=threshold))$a$);
end $finish$;

-- Retry only previously evaluated positive approvals affected by the new bar.
-- Workers still retrieve fresh evidence and revalidate the current native action.
do $retry_policy$
declare r record;answers jsonb;selected text;qualified boolean;n text;a jsonb;ctx jsonb;after_job jsonb;
begin
 for r in select j.*,to_jsonb(j) previous_job from public.admin_review_automation_jobs j
  join public.admin_review_cases c on c.id=j.case_id and c.active and c.fingerprint=j.fingerprint
  where j.status='blocked' and c.item->>'risk' is distinct from 'safety'
   and j.outcome->>'reason' in('insufficient_confidence','protected_review')
   and jsonb_typeof(j.outcome#>'{evaluation,answers}')='object'
  order by j.updated_at,j.case_id for update of j skip locked
 loop
  answers:=r.outcome#>'{evaluation,answers}';
  selected:=null;qualified:=false;
  if answers ? 'translation_fidelity' then
   selected:=api_private.jev_description_translation_candidate(answers,0.7);
   qualified:=selected='approve_translation';
  elsif answers#>>'{decision,choice}' not in('abstain','reject')
   and answers#>>'{support,choice}'='supported' and answers#>>'{risk,choice}'='routine' then
   selected:=answers#>>'{decision,choice}';qualified:=true;
   foreach n in array array['decision','support','risk','support_'||selected] loop
    a:=answers->n;
    if jsonb_typeof(a->'confidence') is distinct from 'number'
     or jsonb_typeof(a#>array['probabilities',a->>'choice']) is distinct from 'number' then qualified:=false;exit;end if;
    if (a->>'confidence')::numeric<0 or (a->>'confidence')::numeric>1
     or (a#>>array['probabilities',a->>'choice'])::numeric<=0.7
     or (a#>>array['probabilities',a->>'choice'])::numeric>1 then qualified:=false;exit;end if;
   end loop;
  end if;
  if not coalesce(qualified,false) then continue;end if;
  ctx:=api_private.jev_context(r.case_id,false);
  if ctx->>'blocker' is not null or not exists(select 1 from jsonb_array_elements(ctx->'candidates') candidate
   where candidate->>'id'=selected and candidate->>'action' in('approve','recheck')) then continue;end if;
  update public.admin_review_automation_jobs set status='retry',attempts=0,next_attempt_at=now(),lease_token=null,
   lease_expires_at=null,updated_at=now(),outcome=outcome||jsonb_build_object('policy_upgrade','approval_above_70:v1')
   where case_id=r.case_id returning to_jsonb(admin_review_automation_jobs) into after_job;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_automation_job',r.case_id,'approval_threshold_retry:v1',r.previous_job,after_job);
 end loop;
end $retry_policy$;
