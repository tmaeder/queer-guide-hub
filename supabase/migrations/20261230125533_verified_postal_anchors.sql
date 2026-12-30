-- Only verified postal districts. A publisher's metro label can differ from
-- the municipality in its street address. Require the original point as well.
create function api_private.reconcile_postal_anchors() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; v public.venues; a public.venues; c public.cities; t public.cities;
 pc text; target_id uuid; changed int:=0;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0; end if;
 for q in select r.* from public.review_queue r
  where r.review_type='city_link_conflict' and r.entity_type='venue' and r.status='pending'
   and r.resolved_at is null and r.resolved_by is null and r.details->>'restricted'='false'
   and r.details->>'reason' in ('region conflict','distant city')
   and left(r.details->>'linked_region',2) in ('AU','JP','IT','BR','TH','AR','ES')
   and not r.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed',
    'mapping_source','member_count','member_ids','source_state_conflicts']
   and not exists(select from public.review_queue h where h.entity_id=r.entity_id and h.entity_type=r.entity_type
    and h.review_type=r.review_type and h.status in ('resolved','rejected') and not h.details?'auto_closed'
    and h.details->>'evidence'=r.details->>'evidence')
   order by r.id for update skip locked
 loop
  begin
   select * into strict v from public.venues where id=q.entity_id and review_status='approved'
    and duplicate_of_id is null and not safety_gated and not gated_location_private
    and category not in ('cruising','toilet') and address is not null and postal_code is not null
    and updated_at<=transaction_timestamp() for update nowait;
   select * into strict c from public.cities where id=v.city_id and country_id=v.country_id
    and id::text=q.details->>'city_id' and region_code=q.details->>'linked_region'
    and name=v.city and name=q.details->>'linked_city' for share nowait;
   if q.details->>'evidence' is distinct from md5(concat_ws('|',c.id,c.country_id,q.details->>'reason',
     v.state,v.city,c.region_code,q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
    or exists(select from public.events where venue_id=v.id)
    or exists(select from public.organizations where primary_venue_id=v.id) then continue; end if;
   select dest.id,d.postcode into strict target_id,pc from (values
    ('Brisbane','Ipswich','AU-QLD','4305','^[0-9]+ [^,]+, Ipswich QLD 4305, Australia$',1500),
    ('Fukuoka','Kitakyushu','JP-40','802-0081','^〒802-0081 福岡県北九州市小倉北区紺屋町[0-9]+-',1800),
    ('Tokyo','Yokohama','JP-14','233-0002','^神奈川県横浜市港南区上大岡西[0-9]+-',6500),
    ('Milan','Novara','IT-21','28100','^[^,]+ [0-9]+, 28100 Novara$',4500),
    ('Milan','Varese','IT-25','21100','^[^,]+ [0-9]+, 21100 Varese$',2500),
    ('Ubatuba','Paraty','BR-RJ','23970-000',', Paraty - RJ, 23970-000$',1500),
    ('Bangkok','Pak Kret','TH-12','11120',', Amphoe Pak Kret, Chang Wat Nonthaburi 11120, Thailand$',3000),
    ('Buenos Aires','Del Viso','AR-B','B1669CKH',', B1669 Del Viso, Provincia de Buenos Aires, Argentina$',1000),
    ('Buenos Aires','Ezeiza','AR-B','1804',', B1804[A-Z]{3} Ezeiza, Provincia de Buenos Aires, Argentina$',2500),
    ('Alicante','Benidorm','ES-VC','03501',', Benidorm$',1000)
   ) d(origin,target,region,postcode,pattern,radius)
   join public.cities dest on dest.name=d.target and dest.region_code=d.region and dest.country_id=c.country_id
    and dest.duplicate_of_id is null and dest.shell_status='real'
   where d.origin=c.name and v.address~d.pattern
    and (v.postal_code=d.postcode or (d.region='JP-40' and v.postal_code in ('802-0005','802-0002')))
    and public.haversine_m(v.latitude,v.longitude,dest.latitude,dest.longitude)<d.radius
    and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)>
     case when q.details->>'expected_region'=d.region and d.region<>c.region_code then 15000 else 20000 end for share of dest nowait;
   select * into strict t from public.cities where id=target_id;
   perform 1 from public.venue_sources where venue_id=v.id for share nowait;
   if not found or api_private.city_link_state_receipt_conflicts(v.id,t.region_code) is distinct from '[]'::jsonb
    or not exists(select from public.venue_sources s where s.venue_id=v.id
     and s.payload#>>'{normalized,location,address}'=v.address
     and s.payload#>>'{normalized,location,lat}'=v.latitude::float8::text
     and s.payload#>>'{normalized,location,lng}'=v.longitude::float8::text)
    or exists(select from public.venue_sources s where s.venue_id=v.id and (
      nullif(trim(s.payload#>>'{normalized,location,address}'),'')<>v.address
      or nullif(trim(s.payload#>>'{raw,city}'),'') not in (c.name,t.name)
      or nullif(trim(s.payload#>>'{normalized,location,city}'),'') not in (c.name,t.name,
       case when t.region_code='AU-QLD' then 'Amberley' else t.name end)
      or nullif(trim(s.payload#>>'{normalized,location,postal_code}'),'')<>pc
      or upper(nullif(trim(s.payload#>>'{normalized,location,country_code}'),''))<>left(t.region_code,2)
      or nullif(s.payload#>>'{normalized,location,lat}','') not in ('0',v.latitude::float8::text)
      or nullif(s.payload#>>'{normalized,location,lng}','') not in ('0',v.longitude::float8::text)))
    then continue; end if;
   update public.venues set city_id=t.id,city=t.name,state=t.region_name,postal_code=pc,updated_at=now()
    where id=v.id returning * into strict a;
   if a.city_id is distinct from t.id or a.city is distinct from t.name or a.state is distinct from t.region_name
    or a.postal_code is distinct from pc or exists(select from unnest(array['country_id','latitude','longitude',
     'address','safety_gated','gated_location_private','review_status','closed_at','seo_indexable','duplicate_of_id']) f
     where to_jsonb(v)->f is distinct from to_jsonb(a)->f)
    then raise exception 'Unexpected venue change';end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values('venue',v.id,'city_link_corrected','resolved',now(),jsonb_build_object(
     'rule','postal_anchor_v1','review_id',q.id,'evidence',q.details->>'evidence',
     'previous_city_id',v.city_id,'previous_city_raw',v.city_raw,'previous_city',v.city,
     'previous_state',v.state,'previous_postcode',v.postal_code,'city_id',t.id,'city',t.name,'state',t.region_name,'postcode',pc));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||'{"auto_closed":"postal_anchor_v1"}'::jsonb where id=q.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   changed:=changed+1;
  exception when no_data_found or too_many_rows or lock_not_available or integrity_constraint_violation or raise_exception then
   continue;
  end;
 end loop;
 return changed;
end $fn$;
revoke all on function api_private.reconcile_postal_anchors() from public,anon,authenticated;

do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='api_private.reconcile_us_event_receipts()';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Evidence workflow changed';end if;
 execute replace(src,anchor,anchor||'+api_private.reconcile_postal_anchors()');
end $patch$;
