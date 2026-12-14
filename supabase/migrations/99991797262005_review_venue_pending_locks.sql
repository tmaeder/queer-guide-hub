set local lock_timeout='5s';
do $patch$
declare d text;
 a text:=$a$where entity_type='event' and entity_id=r.id and review_type='venue_link_candidate' for update nowait$a$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Publisher review lock changed';end if;
 execute replace(d,a,$a$where entity_type='event' and entity_id=r.id and review_type='venue_link_candidate' and status='pending' for update nowait$a$);
end $patch$;
