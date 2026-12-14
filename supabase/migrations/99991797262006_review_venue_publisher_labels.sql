-- The source normalizer removes an explicit city suffix from venue labels.
-- Accept that exact transformation while retaining publisher ID/address checks.
set local lock_timeout='5s';
do $patch$
declare d text; a text:=$a$and es.payload#>>'{raw,venue_name}'=e.venue_name$a$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Publisher venue label guard changed';end if;
 execute replace(d,a,$a$and (es.payload#>>'{raw,venue_name}'=e.venue_name
    or es.payload#>>'{raw,venue_name}'=e.venue_name||', '||(es.payload#>>'{normalized,location,city}'))$a$);
end $patch$;
