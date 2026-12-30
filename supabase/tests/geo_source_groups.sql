begin;
do $checks$
declare n int;
begin
 if has_function_privilege('authenticated','api_private.reconcile_us_event_receipts()','execute')
 or has_function_privilege('anon','api_private.reconcile_us_event_receipts()','execute')
 then raise exception 'Private workflow exposed';end if;
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then raise exception 'Workflow busy';end if;
 n:=api_private.reconcile_us_event_receipts();
 if n<>(select count(*) from public.review_queue where review_type='city_link_corrected'
  and resolved_at=now() and details->>'rule'='us_event_postal_v1')
 then raise exception 'Missing correction receipt';end if;
 if exists(select from public.review_queue q join public.events e on q.entity_id=e.id
  join public.cities c on c.id=e.city_id
  where q.resolved_at=now() and q.details->>'rule'='us_event_postal_v1' and
  (e.safety_gated or e.gated_location_private or not e.is_public or e.venue_id is not null
   or c.country_id<>e.country_id or c.name<>e.city or c.id::text<>q.details->>'city_id'
   or not exists(select from public.event_sources s where s.event_id=e.id and
    s.payload#>>'{raw,city}'=e.city and s.payload#>>'{raw,postal}'=e.postal_code
    and public.resolve_region_code('US',s.payload#>>'{raw,state}')=c.region_code)))
 then raise exception 'Wrong event mapping';end if;
 if api_private.reconcile_us_event_receipts()<>0 then raise exception 'Repeat changes';end if;
end
$checks$;
rollback;
