-- Count Festival brands once; Tours and Cruises share the already-counted Events table.
do $counts$
declare
  v_source text := pg_get_functiondef('api_private.compute_admin_navigation_counts()'::regprocedure);
  v_anchor text := $tables$'target_groups','professions'] loop$tables$;
  v_replacement text := $tables$'target_groups','professions','festivals'] loop$tables$;
begin
  if position(v_replacement in v_source)=0 then
    if position(v_anchor in v_source)=0 then raise exception 'Content count source changed'; end if;
    execute replace(v_source,v_anchor,v_replacement);
  end if;
end $counts$;
select api_private.refresh_admin_navigation_counts();
