-- Routine approval certainty belongs to the exact action, its evidence and risk.
-- Broad support still vetoes missing/conflicting evidence; it is not a second certainty vote.
set local lock_timeout='5s';
do $patch$
declare original text;clean text;
 answer_anchor text:=$old$a:=p_result#>array['evaluation','answers',n];$old$;
 probability_gate text:=$old$((a#>>array['probabilities',a->>'choice'])::numeric<threshold or (threshold=0.7 and (a#>>array['probabilities',a->>'choice'])::numeric=threshold))$old$;
 anchor text;
begin
 select pg_get_functiondef('public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 foreach anchor in array array[answer_anchor,probability_gate] loop
  if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
  then raise exception 'Selected-action support contract changed: %',anchor;end if;
 end loop;
 original:=replace(original,answer_anchor,answer_anchor||$new$
 if n='support' and threshold=0.7 then
  if a->>'type' is distinct from 'choice' or a->>'choice' is distinct from 'supported'
   or jsonb_typeof(a->'confidence') is distinct from 'number'
   or jsonb_typeof(a->'probabilities') is distinct from 'object'
   or (select count(*) from jsonb_object_keys(a->'probabilities'))<>3
   or jsonb_typeof(a#>'{probabilities,supported}') is distinct from 'number'
   or jsonb_typeof(a#>'{probabilities,missing}') is distinct from 'number'
   or jsonb_typeof(a#>'{probabilities,conflicting}') is distinct from 'number'
  then raise exception 'Unverified model confidence';end if;
  if (a->>'confidence')::numeric not between 0 and 1
   or least((a#>>'{probabilities,supported}')::numeric,(a#>>'{probabilities,missing}')::numeric,(a#>>'{probabilities,conflicting}')::numeric)<0
   or greatest((a#>>'{probabilities,supported}')::numeric,(a#>>'{probabilities,missing}')::numeric,(a#>>'{probabilities,conflicting}')::numeric)>1
   or abs((a#>>'{probabilities,supported}')::numeric+(a#>>'{probabilities,missing}')::numeric+(a#>>'{probabilities,conflicting}')::numeric-1)>0.015001
   or (a#>>'{probabilities,supported}')::numeric<greatest((a#>>'{probabilities,missing}')::numeric,(a#>>'{probabilities,conflicting}')::numeric)
  then raise exception 'Unverified model confidence';end if;
 end if;
 $new$);
 execute replace(original,probability_gate,'((n<>''support'' or threshold<>0.7) and '||probability_gate||')');
end $patch$;
