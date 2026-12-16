-- A grouped ID cannot use the underlying case primary-key index. Reuse one
-- authorized snapshot instead of rebuilding every group for each page row.
begin;
set local lock_timeout='5s';
-- PostgreSQL expands SELECT composite_function(...).* into a call per column.
-- Keep one conversion per proposal group; unrelated cases need no conversion.
do $view$
declare definition text;columns text;anchor text:=E'\n SELECT (jsonb_populate_record(';
begin
 definition:=pg_get_viewdef('api_private.admin_review_grouped_worklist'::regclass,true);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
  or (length(definition)-length(replace(definition,'FROM authorized a','')))/length('FROM authorized a')<>1 then
  raise exception 'Grouped view contract changed';
 end if;
 select string_agg(format('a.%I',attname),',' order by attnum) into columns
 from pg_attribute where attrelid='public.admin_review_case_worklist'::regclass and attnum>0 and not attisdropped;
 definition:=replace(split_part(definition,anchor,1),'FROM authorized a','FROM authorized a WHERE a.spec IS NOT NULL');
 execute 'create or replace view api_private.admin_review_grouped_worklist as '||definition
  ||' SELECT r.* FROM projected CROSS JOIN LATERAL jsonb_populate_record(NULL::public.admin_review_case_worklist,row_data) r'
  ||' UNION ALL SELECT '||columns||' FROM authorized a WHERE a.spec IS NULL';
end $view$;
do $migration$
declare definition text;
begin
 definition:=regexp_replace(regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position('WITH search_candidates AS MATERIALIZED (' in definition)=0
  or position('FROM api_private.admin_review_grouped_worklist' in definition)=0 then
  raise exception 'Grouped worklist contract changed';
 end if;
 definition:=replace(definition,'FROM api_private.admin_review_grouped_worklist','FROM grouped_snapshot');
 definition:=replace(definition,'WITH search_candidates AS MATERIALIZED (',
  'WITH grouped_snapshot AS MATERIALIZED (SELECT * FROM api_private.admin_review_grouped_worklist), search_candidates AS MATERIALIZED (');
 execute definition;
end $migration$;
commit;
