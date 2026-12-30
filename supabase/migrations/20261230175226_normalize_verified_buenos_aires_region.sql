-- Buenos Aires is both the capital and a separate province name.
-- Only repair the redundant region on an already linked, unlocated capital record.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:='  with state_receipts as materialized (';
 addition text:=$sql$  update pg_temp.city_link_scan s set new_state=c.region_name, proof='ar_capital_receipt_v1'
  from public.venues v join public.cities c on c.id=v.city_id
  join public.countries k on k.id=c.country_id
  where s.kind='venue' and s.issue='region conflict' and not s.restricted
    and s.entity=v.id and s.linked=c.id and s.expected='AR-B'
    and s.candidate is null and s.new_state is null
    and k.code='AR' and v.country_id=k.id and c.region_code='AR-C'
    and c.name='Buenos Aires' and c.region_name='Autonomous City of Buenos Aires'
    and c.duplicate_of_id is null and c.shell_status='real'
    and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
    and v.city=c.name and v.city_raw=c.name and v.state=c.name
    and v.latitude is null and v.longitude is null and nullif(trim(v.address),'') is null
    and v.postal_code='1089' and v.category='other' and v.data_source='unknown'
    and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
    and exists (select from public.venue_sources z where z.venue_id=v.id
      and z.payload#>>'{raw,city}'=c.name and z.payload#>>'{raw,country}'='Argentina'
      and z.payload#>>'{raw,name}'=v.name and z.payload#>>'{normalized,location,city}'=c.name)
    and not exists (select from public.venue_sources z
      cross join lateral (values (z.payload->'raw'),(z.payload->'normalized'),
        (z.payload#>'{normalized,location}'),(z.payload#>'{raw,location}')) a(j)
      where z.venue_id=v.id and (
        nullif(trim(j->>'city'),'')<>c.name or nullif(trim(j->>'country'),'') not in ('AR','Argentina')
        or nullif(trim(j->>'country_code'),'')<>'AR'
        or nullif(trim(j->>'address'),'')<>v.name
        or nullif(trim(j->>'state'),'') is not null or nullif(trim(j->>'region'),'') is not null
        or nullif(trim(j->>'state_code'),'') is not null or nullif(trim(j->>'region_code'),'') is not null
        or nullif(trim(j->>'postal_code'),'') not in ('1089','C1089')
        or coalesce(nullif(j->>'latitude',''),nullif(j->>'lat',''),'0') !~ '^(0(\.0+)?|-34\.[56][0-9]+)$'
        or nullif(trim(j->>'longitude'),'') not in ('0','0.0') or nullif(trim(j->>'lng'),'') not in ('0','0.0')))
    and not exists (select from public.events e where e.venue_id=v.id)
    and not exists (select from public.organizations o where o.primary_venue_id=v.id)
    and not exists (select from public.review_queue q where q.entity_type='venue' and q.entity_id=v.id
      and q.review_type='city_link_conflict' and q.status='pending'
      and q.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed','member_ids']);

$sql$;
 city_expr text:='city=case when f.proof is not null then';
begin
 if array_length(string_to_array(src,anchor),1)<>2 or array_length(string_to_array(src,city_expr),1)<>2
    or position('ar_capital_receipt_v1' in src)>0 then raise exception 'Unexpected resolver';end if;
 -- A state-only repair has no candidate city.
 execute replace(replace(src,anchor,addition||anchor),city_expr,
   'city=case when f.proof is not null and f.candidate is not null then');
end $patch$;
