-- A new translation evidence policy must wake unchanged legacy blockers once.
set local lock_timeout='5s';
do $patch$
declare d text; anchor text:='else null end context from classified raw';
begin
 d:=regexp_replace(pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure),'--[^' || chr(10) || ']*','','g');
 if position(anchor in d)=0 then raise exception 'Translation fingerprint anchor changed';end if;
 execute replace(d,anchor,$new$when raw.family='record' and item->>'queue_type'='ai-suggestions'
  and item#>>'{meta,suggestion_type}'='translation' and item#>>'{meta,field}'='description' then jsonb_build_object('translation_policy','description_fidelity:v1')
 else null end context from classified raw$new$);
end $patch$;
