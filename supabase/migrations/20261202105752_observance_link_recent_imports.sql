-- A newly imported historical event can predate the 400-day event-date window.
-- Include recently created/edited rows in both matching and stale-link checks.
do $patch$
declare
  source_sql text := pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure);
  old_filter text := '(p_since is null or e.start_date >= p_since)';
  new_filter text := '(p_since is null or e.start_date >= p_since or e.created_at >= now() - interval ''2 days'' or e.updated_at >= now() - interval ''2 days'')';
  occurrences integer;
begin
  if position(new_filter in source_sql)>0 then return; end if;
  occurrences := (length(source_sql)-length(replace(source_sql,old_filter,'')))/length(old_filter);
  if occurrences<>2 then
    raise exception 'Expected matching and demotion filters, found %',occurrences;
  end if;
  execute replace(source_sql,old_filter,new_filter);
end $patch$;

revoke all on function public.run_observance_link(text,timestamptz) from public,anon,authenticated;
grant execute on function public.run_observance_link(text,timestamptz) to service_role;
