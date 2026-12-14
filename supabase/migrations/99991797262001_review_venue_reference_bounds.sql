-- Bind publisher identities before expensive geography and protection checks.
-- PostgreSQL otherwise expands every venue against every event in its city.
set local lock_timeout='5s';
do $patch$
declare d text;
 a text:=$a$  select e.id,v.id venue_id,es.id event_source_id,vs.id venue_source_id,$a$;
 b text:=$b$  from public.events e
  join public.event_sources es on es.event_id=e.id and es.source_slug='outxout' and es.source_entity_id=e.external_id
  join public.venue_sources vs on vs.source_slug='outxout'
   and vs.source_entity_id='venue/'||(es.payload#>>'{normalized,metadata,source_venue_slug}')$b$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 or
  (length(d)-length(replace(d,b,'')))/length(b)<>1 then raise exception 'Publisher reference selector changed';end if;
 d:=replace(d,a,$new$  with targets as materialized (
   select entity_id id from public.review_queue where entity_type='event' and review_type='venue_link_candidate' and status='pending'
   union select event_id from public.event_quality_issues where issue_code='NAMED_VENUE_UNLINKED' and status='open'
  ), source_bindings as materialized (
   select es.id,es.event_id,es.payload#>>'{normalized,metadata,source_venue_slug}' venue_slug
   from targets t join public.events e on e.id=t.id and e.data_source='outxout' and e.venue_id is null
   join public.event_sources es on es.event_id=e.id and es.source_slug='outxout' and es.source_entity_id=e.external_id
  ), bindings as materialized (
   select s.event_id,s.id event_source_id,vs.id venue_source_id
   from source_bindings s join public.venue_sources vs on vs.source_slug='outxout' and vs.source_entity_id='venue/'||s.venue_slug
  )
  select e.id,v.id venue_id,es.id event_source_id,vs.id venue_source_id,$new$);
 execute replace(d,b,$new$  from bindings binding
  join public.events e on e.id=binding.event_id
  join public.event_sources es on es.id=binding.event_source_id
  join public.venue_sources vs on vs.id=binding.venue_source_id$new$);
end $patch$;
