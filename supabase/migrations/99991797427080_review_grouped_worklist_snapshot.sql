-- A grouped ID cannot use the underlying case primary-key index. Reuse one
-- authorized snapshot instead of rebuilding every group for each page row.
begin;
set local lock_timeout='5s';
do $migration$
declare definition text;
begin
 definition:=pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure);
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
