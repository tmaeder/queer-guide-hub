-- Repeated regional geocoder defaults observed at unrelated street addresses.
-- A verified city does not establish a street pin. Keep the address and audit the old point.
create function api_private.reconcile_placeholders() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; v public.venues; a public.venues; c public.cities;
 changed integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0; end if;
 for q in select r.* from public.review_queue r
  where r.review_type='city_link_conflict' and r.status='pending' and r.entity_type='venue'
   and r.resolved_by is null and r.resolved_at is null and r.details->>'restricted'='false'
   and r.details->>'reason'='distant city'
   and r.details->>'linked_region' in ('TW-KHH','TW-TXG','ES-AN','ES-PV','MX-ROO')
   and not r.details ?| array['member_ids','member_count','mapping_source','manual_hold','manual_review_required',
    'force_review','human_reviewed','source_state_conflicts']
   and not exists(select from public.review_queue h where h.entity_type=r.entity_type and h.entity_id=r.entity_id
    and h.review_type=r.review_type and h.status in ('resolved','rejected') and not h.details?'auto_closed'
    and h.details->>'evidence'=r.details->>'evidence')
   order by r.id for update skip locked
 loop
  begin
   select * into strict v from public.venues where id=q.entity_id and review_status='approved'
    and not safety_gated and not gated_location_private and category not in ('cruising','toilet')
    and duplicate_of_id is null and updated_at<=transaction_timestamp()
    and nullif(trim(address),'') is not null for update nowait;
   select * into strict c from public.cities where id=v.city_id and country_id=v.country_id
    and id::text=q.details->>'city_id' and region_code=q.details->>'linked_region'
    and name=q.details->>'linked_city' and duplicate_of_id is null and shell_status='real'
    and (region_code,name,v.latitude,v.longitude) in (values
     ('TW-TXG','Taichung',24.2332076,120.9417368),
     ('TW-KHH','Kaohsiung',23.0108714,120.6660044),
     ('ES-PV','Bilbao',42.9911816,-2.5543023),
     ('ES-AN','Torremolinos',37.3399964,-4.5811614),
     ('ES-AN','Seville',37.3399964,-4.5811614),
     ('MX-ROO','Playa del Carmen',18.8016859,-89.7426971))
    and public.haversine_m(latitude,longitude,v.latitude,v.longitude)>25000 for share nowait;
   if v.city is null or v.city not in (c.name,c.name||' City') or coalesce(v.city_raw,c.name)<>c.name
    or (v.state is not null and public.resolve_region_code(left(c.region_code,2),v.state) is distinct from c.region_code)
    or coalesce(q.details->>'expected_region',c.region_code)<>c.region_code
    or q.details->>'evidence' is distinct from md5(concat_ws('|',c.id,c.country_id,'distant city',v.state,
      v.city,c.region_code,q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
    then continue; end if;
   perform 1 from public.venue_sources where venue_id=v.id for share nowait;
   if not found or api_private.city_link_state_receipt_conflicts(v.id,c.region_code) is distinct from '[]'::jsonb
    or exists(select from public.venue_sources s where s.venue_id=v.id and (
      nullif(trim(s.payload#>>'{normalized,location,city}'),'')<>c.name
      or nullif(trim(s.payload#>>'{raw,city}'),'')<>c.name
      or upper(nullif(trim(s.payload#>>'{normalized,location,country_code}'),''))<>left(c.region_code,2)))
    then continue; end if;
   -- For Taiwan require publisher city + street. Else require city in the full address.
   if left(c.region_code,2)='TW' then
    if not exists(select from public.venue_sources s where s.venue_id=v.id
     and s.payload#>>'{normalized,location,city}'=c.name
     and trim(s.payload#>>'{normalized,location,address}')=trim(v.address)
     and s.payload#>>'{normalized,location,lat}'=v.latitude::float8::text
     and s.payload#>>'{normalized,location,lng}'=v.longitude::float8::text) then continue; end if;
   elsif position(', '||c.name||',' in v.address)=0 then continue;
   end if;
   update public.venues set latitude=null,longitude=null,geocode_attempted=true,updated_at=now()
    where id=v.id returning * into strict a;
   if a.latitude is not null or a.longitude is not null or exists(
    select from unnest(array['city_id','country_id','city','city_raw','state','address','postal_code','review_status',
     'safety_gated','gated_location_private','seo_indexable','closed_at','duplicate_of_id']) f
    where to_jsonb(v)->f is distinct from to_jsonb(a)->f)
    then raise exception 'Unexpected change'; end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values('venue',v.id,'city_link_corrected','resolved',now(),jsonb_build_object(
     'rule','regional_placeholder_v1','review_id',q.id,'evidence',q.details->>'evidence','city_id',c.id,
     'previous_latitude',v.latitude,'previous_longitude',v.longitude,'previous_geocode_attempted',v.geocode_attempted));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||'{"auto_closed":"regional_placeholder_v1"}'::jsonb where id=q.id and status='pending';
   if not found then raise exception 'Review changed'; end if;
   changed:=changed+1;
  exception when no_data_found or lock_not_available or integrity_constraint_violation or raise_exception then
   continue;
  end;
 end loop;
 return changed;
end $fn$;
revoke all on function api_private.reconcile_placeholders() from public,anon,authenticated;

do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='api_private.reconcile_caba_streets()';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Evidence workflow changed'; end if;
 execute replace(src,anchor,anchor||'+api_private.reconcile_placeholders()');
end $patch$;
