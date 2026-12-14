-- Washington, D.C. and Washington D.C. share a city ID. Ignore punctuation
-- only in this corroboration check; canonical city/country IDs must still agree.
set local lock_timeout='5s';
do $patch$
declare d text; a text; b text;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 foreach a in array array[
  $a$public.city_canonical_key(es.payload#>>'{normalized,location,city}')$a$,
  $a$public.city_canonical_key(vs.payload#>>'{normalized,location,city}')$a$,
  $a$public.city_canonical_key(ci.name)$a$
 ] loop
  if position(a in d)=0 then raise exception 'Publisher city corroboration changed';end if;
  d:=replace(d,a,'regexp_replace('||a||',''[^[:alnum:]]'','''',''g'')');
 end loop;
 execute d;
end $patch$;
