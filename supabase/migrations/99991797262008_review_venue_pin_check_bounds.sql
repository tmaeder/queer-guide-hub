-- Country polygons are checked per selected repair, before any writes, rather
-- than for every candidate considered by the sort/limit plan.
set local lock_timeout='5s';
do $patch$
declare d text;
 a text:=$a$and exists(select 1 from public.geo_country_at(v.latitude,v.longitude) g where g.iso_a2=co.code)$a$;
 b text:=$b$ loop
  begin
   perform 1 from public.review_queue$b$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if position(a in d)=0 or position(b in d)=0 then raise exception 'Publisher pin validation changed';end if;
 d:=replace(d,a,'');
 d:=replace(d,$a$publisher_venue_id,v.latitude venue_latitude$a$,
  $a$publisher_venue_id,co.code country_code,v.latitude venue_latitude$a$);
 d:=replace(d,'limit greatest(0,least(coalesce(p_batch,0),100))',
  'limit greatest(0,least(coalesce(p_batch,0)*4,400))');
 d:=replace(d,b,$b$ loop
  exit when n>=greatest(0,least(coalesce(p_batch,0),100));
  if r.copy_pin and not exists(select 1 from public.geo_country_at(r.venue_latitude,r.venue_longitude) g where g.iso_a2=r.country_code)
  then continue;end if;
  begin
   perform 1 from public.review_queue$b$);
 execute d;
end $patch$;
