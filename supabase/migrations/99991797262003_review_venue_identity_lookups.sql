-- Keep exact source bindings as parameterized primary-key lookups. Geography
-- indexes badly underestimate city cohorts and otherwise replace these joins.
set local lock_timeout='5s';
do $patch$
declare d text; a text; b text; r record;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 for r in select * from(values
  ('join public.events e on e.id=binding.event_id',
   'join lateral(select * from public.events where id=binding.event_id offset 0) e on true'),
  ('join public.event_sources es on es.id=binding.event_source_id',
   'join lateral(select * from public.event_sources where id=binding.event_source_id offset 0) es on true'),
  ('join public.venue_sources vs on vs.id=binding.venue_source_id',
   'join lateral(select * from public.venue_sources where id=binding.venue_source_id offset 0) vs on true'),
  ('join public.venues v on v.id=binding.venue_id and v.duplicate_of_id is null and v.closed_at is null',
   'join lateral(select * from public.venues where id=binding.venue_id offset 0) v on v.duplicate_of_id is null and v.closed_at is null')
 ) changes(before_text,after_text) loop
  if (length(d)-length(replace(d,r.before_text,'')))/length(r.before_text)<>1
  then raise exception 'Exact publisher identity join changed';end if;
  d:=replace(d,r.before_text,r.after_text);
 end loop;
 execute d;
end $patch$;
