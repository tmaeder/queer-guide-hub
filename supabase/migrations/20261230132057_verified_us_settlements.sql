-- A different city's exact centre is not a venue pin. Require a unique
-- matching receipt and a postal code belonging to the linked city.
create function api_private.reconcile_foreign_centres() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; v public.venues; c public.cities; other_id uuid; a public.venues;
 changed integer:=0; receipt jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0; end if;
 for q in select r.* from public.review_queue r
  where r.review_type='city_link_conflict' and r.entity_type='venue' and r.status='pending'
   and r.resolved_at is null and r.resolved_by is null and r.details->>'restricted'='false'
   and r.details->>'reason'='distant city' and r.details->>'linked_region'=r.details->>'expected_region'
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
    and category not in ('cruising','toilet') and address~'[0-9]' and postal_code is not null
    and updated_at<=transaction_timestamp() for update nowait;
   select * into strict c from public.cities where id=v.city_id and country_id=v.country_id
    and id::text=q.details->>'city_id' and region_code=q.details->>'linked_region'
    and name=v.city and name=q.details->>'linked_city' and coalesce(v.city_raw,name)=name
    and v.postal_code=any(postal_codes) and shell_status='real' and duplicate_of_id is null
    and public.haversine_m(latitude,longitude,v.latitude,v.longitude)>50000 for share nowait;
   select id into strict other_id from public.cities where country_id=c.country_id and id<>c.id
    and latitude=v.latitude and longitude=v.longitude and name<>c.name and region_code<>c.region_code
    and not coalesce(v.postal_code=any(postal_codes),false) for share nowait;
   if q.details->>'evidence' is distinct from md5(concat_ws('|',c.id,c.country_id,'distant city',
     v.state,v.city,c.region_code,c.region_code,v.latitude::float8,v.longitude::float8,v.safety_gated))
    or exists(select from public.events where venue_id=v.id)
    or exists(select from public.organizations where primary_venue_id=v.id) then continue; end if;
   select payload into strict receipt from public.venue_sources where venue_id=v.id for share nowait;
   if receipt#>>'{normalized,location,address}' is distinct from v.address
    or receipt#>>'{normalized,location,city}' is distinct from c.name
    or receipt#>>'{normalized,location,lat}' is distinct from c.latitude::float8::text
    or receipt#>>'{normalized,location,lng}' is distinct from c.longitude::float8::text
    or nullif(trim(receipt#>>'{raw,city}'),'')<>c.name
    or upper(nullif(trim(receipt#>>'{normalized,location,country_code}'),''))<>left(c.region_code,2)
    or nullif(trim(receipt#>>'{normalized,location,postal_code}'),'')<>v.postal_code
    or api_private.city_link_state_receipt_conflicts(v.id,c.region_code) is distinct from '[]'::jsonb
    then continue; end if;
   update public.venues set latitude=null,longitude=null,geocode_attempted=true,updated_at=now()
    where id=v.id returning * into strict a;
   if a.latitude is not null or a.longitude is not null or exists(select from unnest(array['country_id','city_id',
    'city','city_raw','address','state','postal_code','safety_gated','gated_location_private','review_status',
    'closed_at','seo_indexable','duplicate_of_id']) f where to_jsonb(v)->f is distinct from to_jsonb(a)->f)
    then raise exception 'Unexpected venue change';end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values('venue',v.id,'city_link_corrected','resolved',now(),jsonb_build_object('rule','foreign_centre_v1',
     'review_id',q.id,'evidence',q.details->>'evidence','city_id',c.id,'foreign_centre',other_id,
     'previous_latitude',v.latitude,'previous_longitude',v.longitude,'previous_geocode_attempted',v.geocode_attempted));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||'{"auto_closed":"foreign_centre_v1"}'::jsonb where id=q.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   changed:=changed+1;
  exception when no_data_found or too_many_rows or lock_not_available or integrity_constraint_violation or raise_exception then
   continue;
  end;
 end loop;
 return changed;
end $fn$;
revoke all on function api_private.reconcile_foreign_centres() from public,anon,authenticated;

-- US Census 2024 place polygons and verified addresses. Bind each decision
-- to the reviewed operator, street and point, never a ZIP or name alone.
create function api_private.reconcile_us_place_points() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; v public.venues; a public.venues; c public.cities; t public.cities;
 place_code text; source_url text; pc text; target_id uuid; changed int:=0;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0; end if;
 for q in select r.* from public.review_queue r
  where r.review_type='city_link_conflict' and r.entity_type='venue' and r.status='pending'
   and r.resolved_at is null and r.resolved_by is null and r.details->>'restricted'='false'
   and r.details->>'reason' in ('region conflict','distant city')
   and left(r.details->>'linked_region',2)='US'
   and r.details->>'linked_city' in ('Southfield','Long Beach','Washington, D.C.','Hoboken')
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
    and (name=v.city or (name='Southfield' and v.city='Detroit')) and name=q.details->>'linked_city' for share nowait;
   if q.details->>'evidence' is distinct from md5(concat_ws('|',c.id,c.country_id,q.details->>'reason',
     v.state,v.city,c.region_code,q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
    or exists(select from public.events where venue_id=v.id)
    or exists(select from public.organizations where primary_venue_id=v.id) then continue; end if;
   select dest.id,d.postcode,d.geoid,d.source into strict target_id,pc,place_code,source_url
   from (values
    ('Washington, D.C.','Spa World','13830 Braddock Rd A10',38.8369488,-77.4265204,'Centreville','US-VA','20121','5114440','https://www.spaworldusa.com/contact.html'),
    ('Southfield','Vickies Bar and Grill','112 West Monroe Street',41.6709454,-86.2503714,'South Bend','US-IN','46601','1871000','https://restaurantguru.com/Vickies-South-Bend'),
    ('Long Beach','I Spa','2332 Barranca Pkwy',33.6974658,-117.8328444,'Irvine','US-CA','92606','0636770','https://irvinespa.com/contact-us/'),
    ('Hoboken','Island Spa & Sauna','1769 Lincoln Hwy',40.514065,-74.4068369,'Edison','US-NJ','08817','3402320230','https://www.islandspasauna.com/')
   ) d(origin,label,street,y,x,target,region,postcode,geoid,source)
   join public.cities dest on dest.name=d.target and dest.region_code=d.region and dest.country_id=c.country_id
    and dest.duplicate_of_id is null and dest.shell_status='real'
   where d.origin=c.name and d.label=v.name and d.street=v.address and d.y=v.latitude and d.x=v.longitude
    and public.haversine_m(v.latitude,v.longitude,dest.latitude,dest.longitude)<6000
    and dest.id<>c.id
   for share of dest nowait;
   select * into strict t from public.cities where id=target_id;
   perform 1 from public.venue_sources where venue_id=v.id for share nowait;
   if not found or api_private.city_link_state_receipt_conflicts(v.id,t.region_code) is distinct from '[]'::jsonb
    or not exists(select from public.venue_sources s where s.venue_id=v.id
     and s.payload#>>'{normalized,location,address}'=v.address
     and public.haversine_m(nullif(s.payload#>>'{normalized,location,lat}','')::numeric,
      nullif(s.payload#>>'{normalized,location,lng}','')::numeric,v.latitude,v.longitude)<75)
    or exists(select from public.venue_sources s where s.venue_id=v.id and (
     nullif(trim(s.payload#>>'{normalized,location,address}'),'')<>v.address
     or nullif(trim(s.payload#>>'{normalized,location,postal_code}'),'')<>pc
     or upper(nullif(trim(s.payload#>>'{normalized,location,country_code}'),''))<>'US'
     or nullif(trim(s.payload#>>'{normalized,location,city}'),'') not in (t.name,t.region_name)
     or (nullif(s.payload#>>'{normalized,location,lat}','')::numeric<>0 and
      coalesce(public.haversine_m(nullif(s.payload#>>'{normalized,location,lat}','')::numeric,
       nullif(s.payload#>>'{normalized,location,lng}','')::numeric,v.latitude,v.longitude),99999)>75)))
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
     'rule','us_place_point_v1','geoid',place_code,'source',source_url,'review_id',q.id,'evidence',q.details->>'evidence',
     'previous_city_id',v.city_id,'previous_city_raw',v.city_raw,'previous_city',v.city,
     'previous_state',v.state,'previous_postcode',v.postal_code,'city_id',t.id,'city',t.name,'state',t.region_name,'postcode',pc));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||'{"auto_closed":"us_place_point_v1"}'::jsonb where id=q.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   changed:=changed+1;
  exception when invalid_text_representation or numeric_value_out_of_range or no_data_found or too_many_rows or lock_not_available or integrity_constraint_violation or raise_exception then
   continue;
  end;
 end loop;
 return changed;
end $fn$;
revoke all on function api_private.reconcile_us_place_points() from public,anon,authenticated;

do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='api_private.reconcile_us_event_receipts()';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Evidence workflow changed';end if;
 execute replace(src,anchor,anchor||'+api_private.reconcile_us_place_points()');
 anchor:='api_private.reconcile_verified_venue_regions()';
 src:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Normalization workflow changed';end if;
 execute replace(src,anchor,anchor||'+api_private.reconcile_foreign_centres()');
end $patch$;
