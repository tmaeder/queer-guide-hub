-- A decision already names the case fingerprint. It did not name the record the reviewer was looking at, so
-- an edit or import between loading and clicking went unnoticed. The review page now sends the version it
-- showed; a different one is refused and the page reloads the record.
do $patch$
declare v_fn constant regprocedure:='api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb)'::regprocedure; v_def text;
 v_anchor constant text:=$a$raise exception 'Case evidence changed. Reload before deciding.' using errcode='40001'; end if;$a$;
begin
 v_def:=pg_get_functiondef(v_fn);
 if position('{record_version,updated_at}' in v_def)>0 then return;end if; -- functiondef-assert-ok: idempotence test on code no comment contains
 if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then raise exception 'fingerprint anchor not found exactly once';end if;
 execute replace(v_def,v_anchor,v_anchor||$b$
 if p_action<>'reopen' and p_payload#>>'{record_version,updated_at}' is not null
  and p_payload#>>'{record_version,id}'=c.item->>'entity_id'
  and (api_private.jev_record(p_payload#>>'{record_version,table}',(c.item->>'entity_id')::uuid)->>'updated_at')::timestamptz
   <>(p_payload#>>'{record_version,updated_at}')::timestamptz then
  raise exception 'This record changed since you opened it. Check the current version, then decide.' using errcode='40001'; end if;$b$);
end $patch$;
