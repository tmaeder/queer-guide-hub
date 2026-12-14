set local lock_timeout='5s';
do $patch$
declare d text;
 a text:='select s.event_id,s.id event_source_id,vs.id venue_source_id';
 b text:='join public.venues v on v.id=vs.venue_id and v.duplicate_of_id is null and v.closed_at is null';
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 or
  (length(d)-length(replace(d,b,'')))/length(b)<>1 then raise exception 'Publisher identity binding changed';end if;
 execute replace(replace(d,a,a||',vs.venue_id'),b,
  'join public.venues v on v.id=binding.venue_id and v.duplicate_of_id is null and v.closed_at is null');
end $patch$;
