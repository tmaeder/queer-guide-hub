begin;
do $tests$
declare r record; edited public.venues; before_count int; n int;
begin
 if exists (
  select from pg_proc p where p.oid in ('api_private.reconcile_verified_venue_regions()'::regprocedure,
   'api_private.verified_venue_region(public.venues,public.cities)'::regprocedure,
   'api_private.reconcile_review_evidence()'::regprocedure)
   and (p.proacl is null or exists(select from aclexplode(p.proacl) a where a.grantee<>p.proowner))
 ) then raise exception 'Private evidence routines exposed';end if;
 if pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure)
    not like '%api_private.reconcile_verified_venue_regions()%' then
  raise exception 'Existing reconciliation caller changed';
 end if;
 for r in select v as venue,c as city from public.venues v join public.cities c on c.id=v.city_id
   join public.review_queue q on q.entity_id=v.id and q.entity_type='venue'
   where q.review_type='city_link_conflict' and q.details->>'reason'='region conflict'
    and (q.status='pending' or q.details->>'auto_closed'='verified_region_v1')
    and c.region_code in ('ES-MC','AR-C','US-AR') and not v.safety_gated and not v.gated_location_private
 loop
  edited:=r.venue;
  if (r.city).region_code='ES-MC' then edited.state:='Valencian Community';
  elsif (r.city).region_code='AR-C' then edited.state:='Buenos Aires';
  else edited.state:='Texas';end if;
  if api_private.verified_venue_region(edited,r.city) is null then continue;end if;
  edited.safety_gated:=true;
  if api_private.verified_venue_region(edited,r.city) is not null then raise exception 'Gated venue';end if;
  edited.safety_gated:=false;edited.gated_location_private:=true;
  if api_private.verified_venue_region(edited,r.city) is not null then raise exception 'Private venue';end if;
  edited.gated_location_private:=false;
  if (r.city).region_code='ES-MC' then
   edited.postal_code:='03360';
   if api_private.verified_venue_region(edited,r.city) is not null then raise exception 'Conflicting postcode';end if;
   edited.postal_code:='30001';edited.latitude:=38.27;
  else edited.address:='Unknown';end if;
  if api_private.verified_venue_region(edited,r.city) is not null then raise exception 'Changed evidence';end if;
 end loop;
 select count(*) into before_count from public.review_queue
  where review_type='city_link_corrected' and details->>'rule'='verified_region_v1';
 n:=api_private.reconcile_verified_venue_regions();
 if n<>0 then raise exception 'Unexpected automatic geographic correction';end if;
 if before_count<>(select count(*) from public.review_queue where review_type='city_link_corrected'
  and details->>'rule'='verified_region_v1') then raise exception 'Unexpected geographic correction audit';end if;
 if api_private.reconcile_verified_venue_regions()<>0 then raise exception 'Not idempotent';end if;
end
$tests$;
rollback;
