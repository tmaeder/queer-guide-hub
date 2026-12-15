-- Match the scanner's case-insensitive www alias rule for official hosts.
-- Keep HTTPS, complete occurrence identity, source URL and manual-hold guards.
set local lock_timeout='5s';
do $fix$
declare definition text;anchor text:=$old$substring(s.normalized_data->>'website' from '^https://([^/?#]+)')=
    substring(e.field_provenance#>>'{official_source,url}' from '^https://([^/?#]+)')$old$;
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.reconcile_festival_occurrence_duplicates(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Festival duplicate official-host contract changed';end if;
 execute replace(definition,anchor,$new$regexp_replace(lower(substring(s.normalized_data->>'website' from '^https://([^/?#]+)')),'^www[.]','')=
    regexp_replace(lower(substring(e.field_provenance#>>'{official_source,url}' from '^https://([^/?#]+)')),'^www[.]','')$new$);
end $fix$;
