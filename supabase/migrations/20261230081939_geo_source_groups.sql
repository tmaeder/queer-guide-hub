-- Preserve the original centroid grouping. A shifted centroid can only
-- form its own group of identical, addressless, same-feed mappings.
do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 point text:='and v.latitude=c.latitude and v.longitude=c.longitude and v.address is null and v.city_raw is null';
 grouping text:='group by kind,linked,issue,expected,old_state,restricted,provider having count(*)>1';
begin
 if array_length(string_to_array(src,point),1)<>2 or array_length(string_to_array(src,grouping),1)<>2 then
  raise exception 'City mapping rules changed';end if;
 src:=replace(src,point,$where$
      and v.address is null and v.city_raw is null and (
       (v.latitude=c.latitude and v.longitude=c.longitude)
       or (v.data_source='gays-cruising' and v.latitude between -90 and 90 and v.longitude between -180 and 180
        and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)<100
        and not exists(select from public.review_queue h where h.entity_type='venue' and h.entity_id=v.id
          and h.review_type='city_link_conflict' and h.status='pending'
          and h.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed'])))
 $where$);
 execute replace(src,grouping,$group$
  group by kind,linked,issue,expected,old_state,restricted,provider,
    case when kind='venue' and restricted and issue='region conflict' then evidence end
  having count(*)>1$group$);
end
$patch$;

-- GeoNames US postal directory, checked against publisher records.
-- Use a single original receipt. The old town centre is not a venue pin.
create function api_private.reconcile_us_event_receipts() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; e public.events; t public.cities; old_city public.cities;
 receipt public.event_sources; saved public.events; centre boolean; moved integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0;end if;
 for q in select a.* from public.review_queue a
  where a.status='pending' and a.review_type='city_link_conflict' and a.entity_type='event'
   and a.resolved_at is null and a.resolved_by is null and a.details->>'restricted'='false'
   and a.details->>'linked_region' like 'US-%' and a.details->>'reason' in ('distant city','region conflict')
   and not a.details ?| array['member_ids','member_count','mapping_source','manual_hold','manual_review_required','force_review','human_reviewed','source_state_conflicts']
   and not exists(select from public.review_queue h where h.entity_id=a.entity_id and h.entity_type='event'
    and h.review_type=a.review_type and h.status in ('resolved','rejected') and not h.details?'auto_closed'
    and h.details->>'evidence'=a.details->>'evidence')
  order by a.id for update skip locked
 loop
  begin
   select * into strict e from public.events where id=q.entity_id and venue_id is null and duplicate_of_id is null
    and not safety_gated and not gated_location_private and is_public and review_status='approved'
    and status in ('active','completed') and data_source in ('qcal','lgbtnetwork') and updated_at<=transaction_timestamp() for update nowait;
   select * into strict old_city from public.cities where id=e.city_id and id::text=q.details->>'city_id'
    and country_id=e.country_id and duplicate_of_id is null and region_code=q.details->>'linked_region' for share nowait;
   if q.details->>'evidence' is distinct from md5(concat_ws('|',e.city_id,e.country_id,q.details->>'reason',e.state,e.city,
      old_city.region_code,q.details->>'expected_region',e.latitude::float8,e.longitude::float8,e.safety_gated)) then continue; end if;
   select * into strict receipt from public.event_sources where event_id=e.id for share nowait;
   select c.* into strict t from (values  ('11103',5107464), ('11105',5107464), ('11106',5107464), ('13045',5113790), ('11530',5118226), ('17331',4558475), ('11743',5121636), ('02881',5223006), ('97756',5747882)) ref(zip,gid)
    join public.geonames_places g on g.id=ref.gid and g.country_code='US'
    join public.countries k on k.code='US' and k.id=e.country_id
    join public.cities c on c.country_id=k.id and c.region_code='US-'||g.admin1 and c.name=g.name
    where ref.zip=e.postal_code and c.id<>e.city_id and c.shell_status='real' and c.duplicate_of_id is null
     and (c.geonames_id is null or c.geonames_id=g.id)
     and public.haversine_m(c.latitude,c.longitude,g.latitude::numeric,g.longitude::numeric)<5000
     and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
     and c.timezone=e.timezone and public.resolve_region_code('US',e.state)=c.region_code
     and (nullif(trim(e.city_raw),'') is null or trim(e.city_raw)=c.name)
     and receipt.source_slug=e.data_source and receipt.source_url like 'https://%'
     and receipt.payload#>>'{raw,country}'='US' and receipt.payload#>>'{raw,postal}'=ref.zip
     and receipt.payload#>>'{normalized,location,postal_code}'=ref.zip
     and receipt.payload#>>'{raw,city}'=c.name and receipt.payload#>>'{normalized,location,city}'=c.name
     and public.resolve_region_code('US',receipt.payload#>>'{raw,state}')=c.region_code
     and public.resolve_region_code('US',receipt.payload#>>'{normalized,location,state}')=c.region_code
    for share of c nowait;
   centre:=coalesce(e.latitude=old_city.latitude and e.longitude=old_city.longitude,false);
   if centre or (e.latitude is null and e.longitude is null) then
    if e.data_source<>'lgbtnetwork' or receipt.source_url not like 'https://lgbtnetwork.org/events/%'
     or nullif(trim(e.address),'') is null or e.city is distinct from t.name
     or receipt.payload#>>'{normalized,location,lat}' is not null or receipt.payload#>>'{normalized,location,lng}' is not null
     or receipt.payload#>>'{raw,lat}' is not null or receipt.payload#>>'{raw,lng}' is not null then continue;end if;
   elsif e.latitude is null or e.longitude is null
     or coalesce(public.haversine_m(e.latitude,e.longitude,t.latitude,t.longitude),99999)>2500
     or not exists(select from public.city_region_polygon_lookup('US',extensions.st_setsrid(
       extensions.st_makepoint(e.longitude::float8,e.latitude::float8),4326)) p where p.region_code=t.region_code)
     or not coalesce(abs((receipt.payload#>>'{normalized,location,lat}')::numeric-e.latitude)<0.00001 and
       abs((receipt.payload#>>'{normalized,location,lng}')::numeric-e.longitude)<0.00001,false)
   then continue;end if;
   update public.events set city_id=t.id,city=t.name,state=t.region_name,
    latitude=case when centre then t.latitude else e.latitude end,
    longitude=case when centre then t.longitude else e.longitude end,updated_at=now() where id=e.id;
   select * into strict saved from public.events where id=e.id;
   if (saved.start_date,saved.end_date,saved.city_id,saved.country_id,saved.city,saved.state,saved.timezone,saved.address,saved.postal_code,saved.status,
       saved.is_public,saved.review_status,saved.safety_gated,saved.gated_location_private,saved.venue_id,saved.latitude,saved.longitude)
      is distinct from (e.start_date,e.end_date,t.id,e.country_id,t.name,t.region_name,e.timezone,e.address,e.postal_code,e.status,
       e.is_public,e.review_status,e.safety_gated,e.gated_location_private,e.venue_id,
       case when centre then t.latitude else e.latitude end,case when centre then t.longitude else e.longitude end)
    then raise exception 'Unexpected event change';end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
   values('event',e.id,'city_link_corrected','resolved',now(),jsonb_build_object(
     'rule','us_event_postal_v1','review_id',q.id,'evidence',q.details->>'evidence','receipt',receipt.id,
     'previous_city_id',e.city_id,'city_id',t.id,'previous_city',e.city,'city',t.name,'previous_state',e.state,
     'state',t.region_name,'replaced_centroid',centre));
   update public.review_queue set status='resolved',resolved_at=now(),details=details||'{"auto_closed":"us_event_postal_v1"}'::jsonb
    where id=q.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   moved:=moved+1;
  exception when no_data_found or too_many_rows or invalid_text_representation or numeric_value_out_of_range or
    integrity_constraint_violation or raise_exception or lock_not_available then
   continue;
  end;
 end loop;
 return moved;
end
$fn$;
revoke all on function api_private.reconcile_us_event_receipts() from public,anon,authenticated;

do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='''relinked'',moved,''retained'',retained';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Evidence workflow changed'; end if;
 execute replace(src,anchor,'''relinked'',moved+api_private.reconcile_us_event_receipts(),''retained'',retained');
end
$patch$;
