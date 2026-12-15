-- Completed single-source business links use their own case family.
-- Preserve the existing live-source, member, fingerprint and audit guards.
set local lock_timeout='5s';
do $fix$
declare definition text;anchor text:='c.family=''record''';
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.reconcile_completed_record_cases(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>2
 then raise exception 'Completed source family contract changed';end if;
 execute replace(definition,anchor,
  '(c.family=''record'' or (c.family=''business_link'' and c.review_queue_type=''business-quality''))');
end $fix$;
