-- Internal retirement of technical import labels preserves the parent's indexing
-- choice. Semantic assignments still use their existing publication gates.
do $cleanup$
declare r record;original text;clean text;
begin
 for r in select * from(values
  ('redundant_country_import_marker',
   $old$e->>'review_status'='approved' and e->>'seo_indexable'='true'$old$,
   $new$e->>'review_status'='approved' and e->>'seo_indexable' in('true','false')$new$),
  ('retired_import_tag',
   $old$e->>'seo_indexable'='true' and e->>'review_status'='approved'$old$,
   $new$(e->>'seo_indexable'='true' or (e->>'seo_indexable'='false' and t.publication_role='utility')) and e->>'review_status'='approved'$new$)
 ) patches(name,needle,replacement)
 loop
  select pg_get_functiondef(('api_private.'||r.name||'(text,uuid,text,boolean)')::regprocedure),
   regexp_replace(regexp_replace(pg_get_functiondef(('api_private.'||r.name||'(text,uuid,text,boolean)')::regprocedure),
    '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
  if (length(clean)-length(replace(clean,r.needle,'')))/length(r.needle)<>1
  then raise exception 'Import cleanup publication contract changed: %',r.name;end if;
  execute replace(original,r.needle,r.replacement);
 end loop;
end $cleanup$;

