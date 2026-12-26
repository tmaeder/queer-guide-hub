-- Duplicate reviews for events reached the review automation without either event: api_private.jev_context
-- loads the two records only for venues and cities, and overwrites the publisher links it had just read.
-- "BarOmeter / Barometer" therefore had one address left, the organiser's programme page, which answers
-- with a bot check, while the listing pages on 360.ch and gay.ch were stored all along.
--
-- Now both events and the publisher links are passed on. Merging two events stays a person's decision:
-- api_private.jev_apply refuses it, unchanged.
do $patch$
declare v_fn constant regprocedure:='api_private.jev_context(uuid,boolean)'::regprocedure; v_def text; r record;
begin
 v_def:=pg_get_functiondef(v_fn);
 for r in select * from (values
  ($a$when s->>'entity_type'='city' then 'cities' else null end$a$,$b$when s->>'entity_type'='city' then 'cities' when s->>'entity_type'='event' then 'events' else null end$b$),
  ($a$ rawrel:=jsonb_build_object('canonical',api_private.jev_record(t,$a$,$b$ rawrel:=rawrel||jsonb_build_object('canonical',api_private.jev_record(t,$b$)) t(a,b)
 loop
  if position(r.b in v_def)>0 then continue;end if; -- functiondef-assert-ok: idempotence test on code no comment contains
  if (length(v_def)-length(replace(v_def,r.a,'')))/length(r.a)<>1 then raise exception 'jev_context anchor not found exactly once: %',r.a;end if;
  v_def:=replace(v_def,r.a,r.b);
 end loop;
 execute v_def;
end $patch$;

-- Read these again: open event duplicates blocked for want of a source, and any case whose "source" was a
-- bot check. The delay lets the worker that recognises such pages deploy first.
update public.admin_review_automation_jobs j
set status='queued',attempts=0,next_attempt_at=now()+interval '45 minutes',lease_token=null,lease_expires_at=null,outcome='{}',updated_at=now()
from public.admin_review_cases c
where c.id=j.case_id and c.active and j.status='blocked'
 and ((c.review_queue_type='dedup-review' and c.item->>'content_type'='event'
   and j.outcome->>'reason' in ('missing_source','missing_source_url','source_unavailable'))
  or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(j.outcome->'evidence')='array' then j.outcome->'evidence' else '[]' end) x
   where length(x->>'text')<1500 and x->>'text' ~* 'powered by crowdsec|browser is being verified|making sure you.re not a bot'));
