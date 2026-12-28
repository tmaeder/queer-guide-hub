-- Resolve cross-region city collisions only on current public records.
-- A provider's explicit state can supersede a derived venue state. No
-- address, coordinates or private payload are copied to the review log.
create or replace function api_private.review_city_target(q public.review_queue)
returns uuid language sql stable set search_path='' as $sql$
with input as materialized (
 select v.city_id,v.country_id,v.latitude lat,v.longitude lng,v.state,v.city,v.city_raw,v.safety_gated,v.postal_code,
   x.label,x.source_state
 from public.venues v
 cross join lateral (
   select min(lower(trim(s.payload#>>'{normalized,location,city}'))) label,
     min(nullif(trim(s.payload#>>'{raw,state}'),'')) source_state
   from public.venue_sources s where s.venue_id=v.id
   having count(distinct lower(trim(s.payload#>>'{normalized,location,city}')))=1
     and count(distinct nullif(trim(s.payload#>>'{raw,state}'),''))<=1
 ) x
 where q.entity_type='venue' and v.id=q.entity_id and v.duplicate_of_id is null
   and not v.safety_gated and not v.gated_location_private and v.category<>'cruising'
   and v.review_status='approved' and v.seo_indexable and v.closed_at is null
 union all
 select e.city_id,e.country_id,e.latitude,e.longitude,e.state,e.city,e.city_raw,e.safety_gated,e.postal_code,
   lower(trim(e.city)),e.state
 from public.events e
 where q.entity_type='event' and e.id=q.entity_id and e.venue_id is null and e.duplicate_of_id is null
   and not e.safety_gated and not e.gated_location_private and e.is_public
   and e.status in ('active','completed') and e.review_status='approved'
), base as materialized (
 select i.*,k.code,c.name old_name,c.region_code old_region,public.resolve_region_code(k.code,i.state) hint
 from input i join public.cities c on c.id=i.city_id and c.country_id=i.country_id
 join public.countries k on k.id=c.country_id
 where c.region_code like 'US-%' and k.code='US' and lower(trim(i.city))=lower(trim(c.name))
   and q.review_type='city_link_conflict' and q.status='pending'
   and q.details->>'linked_region'=c.region_code
   and q.details->>'reason' in ('region conflict','distant city','non settlement')
   and q.details->'restricted'='false'::jsonb and not q.details ?| array['member_ids','member_count','manual_hold','manual_review_required','human_reviewed','force_review','mapping_source']
   and c.id::text=q.details->>'city_id' and c.duplicate_of_id is null
   and (public.haversine_m(i.lat,i.lng,c.latitude,c.longitude)>30000 or
     (q.entity_type='venue' and q.details->>'reason'='region conflict' and public.haversine_m(i.lat,i.lng,c.latitude,c.longitude)>4000))
   and i.lat between -90 and 90 and i.lng between -180 and 180 and (i.lat<>0 or i.lng<>0)
   and md5(concat_ws('|',i.city_id,i.country_id,q.details->>'reason',i.state,i.city,c.region_code,q.details->>'expected_region',
      i.lat::float8,i.lng::float8,i.safety_gated))=q.details->>'evidence'
), matches as materialized (
 select b.*,t.id target,t.name,t.name_en,t.region_code reg,t.region_name,t.postal_codes,
   count(*) over() match_count
 from base b join public.cities t on t.country_id=b.country_id and t.duplicate_of_id is null
   and b.label in (lower(t.name),lower(t.name_en))
   and abs(t.latitude-b.lat)<.07 and abs(t.longitude-b.lng)<.2
   and public.haversine_m(b.lat,b.lng,t.latitude,t.longitude)<6000
   and t.region_code like 'US-%' and t.shell_status='real' and (t.geonames_id is not null or exists (
     select from public.geonames_places g where g.country_code='US' and 'US-'||g.admin1=t.region_code
       and g.name=t.name and abs(g.latitude-t.latitude)<.07 and abs(g.longitude-t.longitude)<.2
       and public.haversine_m(g.latitude::numeric,g.longitude::numeric,t.latitude,t.longitude)<6000
   ))
   and t.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and lower(t.name)<>lower(coalesce(t.region_name,''))
   and not exists(select from public.geo_subdivisions sd where sd.country_code=b.code and lower(sd.name)=lower(t.name))
)
select m.target from matches m
where m.match_count=1
  and ((m.label=lower(trim(m.old_name)) and m.reg<>m.old_region)
    or (q.entity_type='venue' and m.label<>lower(trim(m.old_name)) and m.postal_code=any(m.postal_codes)
      and m.reg=public.resolve_region_code(m.code,m.source_state)
      and (m.reg<>m.old_region or m.reg=m.hint)))
  and (m.postal_code is null or not exists(select from public.cities z where z.id=m.city_id
    and m.postal_code=any(z.postal_codes) and not coalesce(m.postal_code=any(m.postal_codes),false)))
  and m.reg=public.resolve_region_code(m.code,m.region_name)
  and m.reg=(select p.region_code from public.city_region_polygon_lookup(m.code,
    extensions.st_setsrid(extensions.st_makepoint(m.lng::float8,m.lat::float8),4326)) p)
  and (nullif(trim(m.city_raw),'') is null or lower(trim(m.city_raw)) in (m.label,lower(m.name),lower(m.name_en)))
  and (m.reg=public.resolve_region_code(m.code,m.source_state)
    or (m.source_state is null and m.code='US' and m.postal_code ~ '^[0-9]{5}$' and m.postal_code=any(m.postal_codes)))
  and ((q.entity_type='event' and exists(
     select from public.event_sources s where s.event_id=q.entity_id
       and lower(trim(s.payload#>>'{normalized,location,city}'))=m.label
       and public.resolve_region_code(m.code,s.payload#>>'{normalized,location,state}')=m.reg)
    and not exists(select from public.event_sources s
      cross join lateral (values (s.payload#>>'{normalized,location,state}',s.payload#>>'{normalized,location,city}'),
        (s.payload#>>'{raw,state}',s.payload#>>'{raw,city}')) f(st,city)
      where s.event_id=q.entity_id and (upper(nullif(trim(s.payload#>>'{raw,country}'),'')) not in ('US','USA','UNITED STATES','UNITED STATES OF AMERICA')
         or (nullif(trim(f.st),'') is not null and public.resolve_region_code(m.code,trim(f.st)) is distinct from m.reg)
         or nullif(lower(trim(f.city)),'')<>m.label))
    ) or (q.entity_type='venue' and
    api_private.city_link_state_receipt_conflicts(q.entity_id,m.reg)='[]'::jsonb
    and not exists(select from public.venue_sources s where s.venue_id=q.entity_id
      and upper(nullif(trim(s.payload#>>'{raw,country}'),'')) not in ('US','USA','UNITED STATES','UNITED STATES OF AMERICA'))
    and not exists(select from public.venue_sources s where s.venue_id=q.entity_id
      and nullif(trim(s.payload#>>'{raw,city}'),'') is not null
      and lower(trim(s.payload#>>'{raw,city}'))<>all(array[m.label,lower(m.name),coalesce(lower(m.name_en),'')]))
    and not exists(select from public.events e where e.venue_id=q.entity_id and e.duplicate_of_id is null and e.city_id is distinct from m.target)
    and not exists(select from public.organizations o where o.primary_venue_id=q.entity_id and o.duplicate_of_id is null and o.city_id is distinct from m.target)
  ))
$sql$;
revoke all on function api_private.review_city_target(public.review_queue) from public,anon,authenticated;

create or replace function api_private.reconcile_review_evidence()
returns jsonb language plpgsql set search_path='' as $run$
declare q public.review_queue; t public.cities; before_row jsonb; after_row jsonb;
  moved int:=0; retained int:=0; target uuid;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return '{"busy":true}'::jsonb; end if;
 for q in select r.* from public.review_queue r where r.review_type='city_link_conflict'
  and r.status='pending' and r.entity_type in ('venue','event') and r.details->'restricted'='false'::jsonb
  and r.details->>'linked_region' like 'US-%'
  and r.resolved_by is null and r.resolved_at is null
  and not exists(select from public.review_queue h where h.entity_type=r.entity_type and h.entity_id=r.entity_id
     and h.review_type='city_link_conflict' and h.status in ('resolved','rejected') and not h.details ? 'auto_closed'
     and h.details->>'evidence'=r.details->>'evidence')
  and api_private.review_city_target(r) is not null
  order by r.id for update skip locked
 loop
  begin
   if q.entity_type='venue' then
    select to_jsonb(v) into before_row from public.venues v where v.id=q.entity_id for update nowait;
    perform 1 from public.venue_sources s where s.venue_id=q.entity_id for share nowait;
   else
    select to_jsonb(e) into before_row from public.events e where e.id=q.entity_id for update nowait;
    perform 1 from public.event_sources s where s.event_id=q.entity_id for share nowait;
   end if;
   if before_row is null or (before_row->>'updated_at')::timestamptz>transaction_timestamp() then continue; end if;
   target:=api_private.review_city_target(q);
   if target is null then continue; end if;
   select * into strict t from public.cities where id=target for share nowait;
   if api_private.review_city_target(q) is distinct from target then continue; end if;
   if q.entity_type='venue' then
    update public.venues v set city_id=t.id,city=t.name,state=t.region_name,updated_at=now()
    where v.id=q.entity_id;
   else
    update public.events e set city_id=t.id,city=t.name,state=t.region_name,updated_at=now()
    where e.id=q.entity_id;
   end if;
   if q.entity_type='event' then
    select to_jsonb(e) into after_row from public.events e where e.id=q.entity_id;
   else
    select to_jsonb(v) into after_row from public.venues v where v.id=q.entity_id;
   end if;
   if after_row->>'city_id' is distinct from t.id::text or after_row->>'city' is distinct from t.name
    or after_row->>'state' is distinct from t.region_name or exists(
     select from unnest(array['latitude','longitude','country_id','postal_code','address','is_public',
       'status','review_status','safety_gated','gated_location_private','seo_indexable','duplicate_of_id']) f
     where before_row->f is distinct from after_row->f
    ) then raise exception 'City correction failed validation'; end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values(q.entity_type,q.entity_id,'city_link_corrected','resolved',now(),jsonb_build_object(
     'rule','city_region_receipt_v2','previous_city_id',before_row->>'city_id','city_id',t.id,
     'previous_city',before_row->>'city','city',t.name,'previous_state',before_row->>'state',
     'state',t.region_name,'evidence',q.details->>'evidence','review_id',q.id));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||'{"auto_closed":"city_region_receipt_v2"}'::jsonb where id=q.id and status='pending';
   if not found then raise exception 'Review changed'; end if;
   moved:=moved+1;
  exception when integrity_constraint_violation or raise_exception or lock_not_available then
   retained:=retained+1;
   raise log 'City evidence retained for % (%)',q.id,sqlstate;
  end;
 end loop;

 return jsonb_build_object('relinked',moved,'retained',retained);
end
$run$;
revoke all on function api_private.reconcile_review_evidence() from public,anon,authenticated;

-- Run after city-link-integrity with the same transaction lock. A missed
-- or locked record stays pending and is checked again on the next run.
select cron.schedule('review-city-region-receipts','33 3 * * *',
  $job$set lock_timeout='3s'; set statement_timeout='3min'; select api_private.reconcile_review_evidence();$job$);
