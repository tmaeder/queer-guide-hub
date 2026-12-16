-- These internal reconcilers lock and own the source transition. Confirm its
-- actual post-trigger state without rebuilding the general review projection.
do $closure$
declare r record;original text;clean text;anchor text;
 update_anchor text:='where s.id=r.id returning to_jsonb(s) into after_source;';
 guard_anchor text:='if after_source-array';
 projection_anchor text:=$old$if public.admin_review_item('tags',r.id) is not null then continue;end if;$old$;
begin
 for r in select * from(values
  ('reconcile_redundant_location_tags','rejected'),
  ('reconcile_country_import_markers','rejected'),
  ('reconcile_retired_import_tags','rejected'),
  ('reconcile_archived_tag_proposals','superseded')
 ) policies(name,terminal_status)
 loop
  select pg_get_functiondef(('api_private.'||r.name||'(integer,boolean)')::regprocedure),
   regexp_replace(regexp_replace(pg_get_functiondef(('api_private.'||r.name||'(integer,boolean)')::regprocedure),
    '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
  foreach anchor in array array[update_anchor,guard_anchor,projection_anchor] loop
   if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
   then raise exception 'Owned tag source closure contract changed: %',r.name;end if;
  end loop;
  original:=replace(original,update_anchor,update_anchor||E'\n  select to_jsonb(s) into after_source from public.tag_suggestions s where s.id=r.id;');
  original:=replace(original,guard_anchor,format('if after_source->>''status'' is distinct from %L or after_source-array',r.terminal_status));
  execute replace(original,projection_anchor,'');
 end loop;
end $closure$;
