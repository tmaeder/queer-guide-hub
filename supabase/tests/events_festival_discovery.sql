-- Read-only production regression; all assertions run with anonymous visibility.
begin;
set local role anon;
do $$
declare child public.events%rowtype; result jsonb; count_rows integer;
begin
  select * into child from public.events
  where parent_event_id is not null and duplicate_of_id is null and status='active'
    and series_next and not safety_gated and coalesce(end_date,start_date)>now()
  order by start_date limit 1;
  if child.id is null then raise exception 'No visible upcoming programme child: test has no positive control'; end if;

  select count(*) into count_rows from public.search_events(
    p_city_id=>child.city_id, p_search=>child.title, p_limit=>10000) s
    where (s.event->>'id')::uuid=child.id;
  if count_rows<>1 then raise exception 'Specific search hides matching programme child'; end if;

  select s.event into result from public.search_events(
    p_city_id=>child.city_id, p_event_type=>child.event_type, p_limit=>10000) s
    where (s.event->>'id')::uuid=child.id;
  if result is null then raise exception 'Category hides matching programme child'; end if;
  if result->'parent'->>'id' is distinct from child.parent_event_id::text
    then raise exception 'Matching session is missing parent context'; end if;

  result:=public.event_programme(child.parent_event_id);
  if exists(select 1 from jsonb_array_elements(result->'children') c
    where not (c ? 'date_precision') or c->>'date_precision' not in ('day','datetime')
      or c ? 'field_provenance') then raise exception 'Public programme precision missing or raw provenance exposed';end if;
  if exists(select 1 from jsonb_array_elements(result->'children') c
    join public.events e on e.id=(c->>'id')::uuid
    where c->>'date_precision' is distinct from
      case when e.field_provenance#>>'{start_date,precision}'='day' then 'day' else 'datetime' end)
    then raise exception 'Programme guessed precision from timestamps';end if;

  select count(*) into count_rows from public.search_events(p_limit=>1000000) s
    where s.event->>'parent_event_id' is not null or s.event->>'duplicate_of_id' is not null;
  if count_rows<>0 then raise exception 'Broad browse leaks ungrouped children'; end if;

  if public.festival_programme_coverage('00000000-0000-0000-0000-000000000000') is not null
    then raise exception 'Unknown event exposes scan data'; end if;
  if exists (select 1 from public.events e where e.festival_id is not null and e.safety_gated
    and public.festival_programme_coverage(e.id) is not null)
    then raise exception 'Anonymous coverage leaks gated events'; end if;
  if (select prosecdef from pg_proc where oid='public.festival_programme_coverage(uuid)'::regprocedure)
    then raise exception 'Exposed coverage RPC must use invoker rights'; end if;
  if has_table_privilege('anon','public.festival_programme_scans','select')
    then raise exception 'Crawler internals exposed'; end if;
end $$;
rollback;
