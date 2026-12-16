-- Native import labels are trimmed; keep the original captured raw label intact.
set local lock_timeout='5s';
do $label$
declare original text;clean text;
 anchor text:=$old$s.metadata->>'raw_label' is distinct from s.suggested_tag_name$old$;
begin
 original:=pg_get_functiondef('api_private.reconcile_unmapped_import_tags(integer,boolean)'::regprocedure);
 clean:=regexp_replace(regexp_replace(original,'/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
 then raise exception 'Unmapped raw label contract changed';end if;
 execute replace(original,anchor,$new$btrim(s.metadata->>'raw_label') is distinct from s.suggested_tag_name$new$);
end $label$;
