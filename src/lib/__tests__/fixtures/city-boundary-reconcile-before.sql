CREATE OR REPLACE FUNCTION api_private.reconcile_city_links()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  f record; corrected uuid; moved int:=0; normalized int:=0; queued int; closed int;
begin
  if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then
    return jsonb_build_object('busy',true);
  end if;
  create temporary table city_link_scan on commit drop as
    select * from api_private.city_link_conflicts();
  create unique index on pg_temp.city_link_scan(kind,entity);
  analyze pg_temp.city_link_scan;

  -- Require a unique nearby settlement, agreeing region and a separate source signal.
  alter table pg_temp.city_link_scan add column proof text;
  with supported as (
with candidates as materialized (
 select v.id,v.city_id, v.country_id,v.latitude,v.longitude,v.city,v.city_raw,v.postal_code,v.address,v.data_source,
   c.region_code,v.state
 from public.venues v join public.cities c on c.id=v.city_id
 where v.duplicate_of_id is null and not v.safety_gated and c.country_id=v.country_id
 and (abs(v.latitude-c.latitude)>.25 or abs(v.longitude-c.longitude)>.25)
 and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)>30000
), nearby as materialized (
 select a.id,t.id target,t.name,t.region_code,a.city,a.city_raw,a.address,a.postal_code,a.data_source,a.country_id
 from candidates a join public.cities t on t.country_id=a.country_id and t.duplicate_of_id is null
 and t.shell_status='real' and lower(t.name)<>lower(coalesce(t.region_name,'')) and length(t.name)>2 and t.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
 and abs(t.latitude-a.latitude)<.05 and abs(t.longitude-a.longitude)<.1
 and public.haversine_m(a.latitude,a.longitude,t.latitude,t.longitude)<5000
 join public.countries k on k.id=t.country_id
 where t.region_code=coalesce(public.resolve_region_code(k.code,a.state),a.region_code)
 and not exists(select from public.geo_subdivisions sd where sd.country_code=k.code and lower(sd.name)=lower(t.name))
 and t.region_code=(select p.region_code from public.city_region_polygon_lookup(k.code,
   extensions.st_setsrid(extensions.st_makepoint(a.longitude::float8,a.latitude::float8),4326)) p)
), direct as (
 select n.*,case when lower(n.name)=lower(n.city_raw) then 'raw'
 when lower(n.name)=any(regexp_split_to_array(lower(n.address),'\s*,\s*')) then 'address'
 when (api_private.verified_postal_locality(n.name,n.postal_code,n.address,c.field_provenance->'verified_postal_locality')
   or api_private.explicit_us_locality(n.name,n.region_code,n.postal_code,n.address,c.field_provenance->'verified_settlement'))
   and api_private.city_link_state_receipt_conflicts(n.id,n.region_code)='[]'::jsonb
   and exists(select from public.venues v where v.id=n.id and not v.gated_location_private
    and v.category not in ('cruising','toilet') and not exists(
     select from public.review_queue q where q.entity_id=v.id and q.entity_type='venue'
     and q.review_type='city_link_conflict' and q.status='pending'
     and q.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed']))
   then 'verified_postal_locality'
 when length(trim(n.postal_code))>=4 and exists(
   select from public.venues w where w.postal_code=n.postal_code and w.country_id=n.country_id
    and w.city_id=n.target and w.duplicate_of_id is null and not w.safety_gated
    and w.data_source<>n.data_source and lower(w.address)<>lower(n.address)
    and abs(w.latitude-c.latitude)<.08 and abs(w.longitude-c.longitude)<.10 and w.latitude<>c.latitude
    having count(distinct lower(w.address))>=2 and count(distinct w.latitude)>=2
 ) then 'postcode' end basis
 from nearby n join public.cities c on c.id=n.target
)
select id,(array_agg(target))[1] target,min(basis) basis from direct where basis is not null group by id having count(*)=1
  )
  update pg_temp.city_link_scan s set candidate=h.target,proof=h.basis
    from supported h where s.entity=h.id and s.kind='venue' and s.issue='distant city'
    and not s.restricted and s.candidate is null;

  alter table pg_temp.city_link_scan add column state_source_conflicts jsonb;
  update pg_temp.city_link_scan s set new_state=c.region_name, proof='ar_capital_receipt_v1'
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

  with state_receipts as materialized (
    select s.entity,api_private.city_link_state_receipt_conflicts(s.entity,c.region_code) conflicts
    from pg_temp.city_link_scan s join public.cities c on c.id=s.linked
    where s.kind='venue' and not s.restricted and s.issue='region conflict'
      and s.candidate is null and s.new_state is not null
  )
  update pg_temp.city_link_scan s set new_state=null,state_source_conflicts=h.conflicts,
    evidence=md5(concat_ws('|',s.evidence,'source_state_conflict:v1',h.conflicts::text))
  from state_receipts h where s.kind='venue' and s.entity=h.entity and h.conflicts<>'[]'::jsonb;

  -- Recheck state-only repairs made before receipt protection was introduced.
  with past as materialized (
    select distinct v.id entity, v.city_id linked, c.region_code, v.state, v.data_source, api_private.city_link_state_receipt_conflicts(v.id,c.region_code) conflicts
 from public.review_queue q join public.venues v on q.entity_id=v.id join public.cities c on c.id=v.city_id
 where q.review_type='city_link_corrected' and q.entity_type='venue'
 and q.details->>'previous_city_id'=q.details->>'city_id' and q.details->>'city_id'=v.city_id::text
 and q.details->>'state'=v.state and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
  )
  insert into pg_temp.city_link_scan(kind,entity,linked,issue,expected,restricted,evidence,state_source_conflicts)
  select 'venue',p.entity,p.linked,'source region conflict',
    (select case when count(distinct x->>'asserted_region')=1 then min(x->>'asserted_region') end
     from jsonb_array_elements(p.conflicts) x),false,
    md5(concat_ws('|','state_receipt',p.entity,p.linked,p.region_code,p.state,p.conflicts::text)),p.conflicts
  from past p where p.conflicts<>'[]'::jsonb
  on conflict(kind,entity) do nothing;

  -- Use the original city label only when every nonempty import agrees.
  with inputs as materialized (
 select v.id,v.country_id,v.city_id,v.latitude,v.longitude,v.state,k.code,v.city,
  min(trim(s.payload#>>'{normalized,location,city}')) label
 from pg_temp.city_link_scan scan
 join public.venues v on scan.entity=v.id and scan.kind='venue' and not scan.restricted and scan.issue in ('region conflict','distant city','non settlement') and scan.candidate is null and scan.new_state is null
 join public.cities c on v.city_id=c.id join public.countries k on k.id=v.country_id
 join public.venue_sources s on s.venue_id=v.id
 where v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
 and c.country_id=v.country_id and c.duplicate_of_id is null
 and (abs(v.latitude-c.latitude)>.25 or abs(v.longitude-c.longitude)>.25)
 and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)>30000
 and nullif(trim(s.payload#>>'{normalized,location,city}'),'') is not null
 group by v.id,k.code
 having count(distinct lower(trim(s.payload#>>'{normalized,location,city}')))=1
), matched as materialized (
 select i.*,t.name,t.id target,t.region_code
 from inputs i join public.cities t on t.country_id=i.country_id and abs(t.latitude-i.latitude)<.1 and abs(t.longitude-i.longitude)<.2
 and t.duplicate_of_id is null and t.shell_status='real'
 and lower(i.label) in (lower(t.name),lower(t.name_en))
 and t.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
 and lower(t.name)<>lower(coalesce(t.region_name,''))
 and public.haversine_m(i.latitude,i.longitude,t.latitude,t.longitude)<8000
 and not exists(select from public.geo_subdivisions sd where sd.country_code=i.code and lower(sd.name)=lower(t.name))
), checked as (
 select a.*,p.region_code poly,public.resolve_region_code(a.code,a.state) st,
 api_private.city_link_state_receipt_conflicts(a.id,a.region_code) receipts from matched a
 left join lateral public.city_region_polygon_lookup(a.code,extensions.st_setsrid(extensions.st_makepoint(a.longitude::float8,a.latitude::float8),4326)) p on true
), supported_receipt as (
    select a.id,(array_agg(a.target))[1] target
    from checked a
    where a.receipts='[]'::jsonb and a.poly=a.region_code and a.st=a.region_code
      and not exists(select from public.venue_sources z where z.venue_id=a.id
        and nullif(lower(trim(z.payload#>>'{raw,city}')),'') not in (lower(a.name),lower(a.label)))
    group by a.id having count(*)=1
  )
  update pg_temp.city_link_scan s set candidate=h.target,proof='unanimous_city_receipt'
  from supported_receipt h where s.entity=h.id and s.kind='venue';
  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s
    where (s.candidate is not null or s.new_state is not null)
    and not exists(select from public.review_queue q where q.review_type='city_link_conflict'
      and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
      and q.status in ('rejected','resolved') and not q.details ? 'auto_closed')
    order by s.entity
  loop
    begin
      update public.venues v set city_id=coalesce(f.candidate,v.city_id),
        city=case when f.proof is not null and f.candidate is not null then (select name from public.cities where id=f.candidate) else v.city end,
        state=coalesce(f.new_state,v.state),updated_at=now()
      from public.cities c
      where v.id=f.entity and not v.safety_gated and v.city_id=f.linked and v.duplicate_of_id is null
        and c.id=v.city_id and c.duplicate_of_id is null and v.country_id=c.country_id
        and v.updated_at<=transaction_timestamp()
        and (f.new_state is null or f.candidate is not null
          or api_private.city_link_state_receipt_conflicts(v.id,c.region_code)='[]'::jsonb)
        and md5(concat_ws('|',v.city_id,v.country_id,f.issue,v.state,v.city,c.region_code,f.expected,
          v.latitude::float8,v.longitude::float8,v.safety_gated))=f.evidence
        and not exists(select from public.events e where e.venue_id=v.id and e.duplicate_of_id is null
                       and f.candidate is not null and e.city_id is distinct from f.candidate)
        and not exists(select from public.organizations o where o.primary_venue_id=v.id and o.duplicate_of_id is null
                       and f.candidate is not null and o.city_id is distinct from f.candidate)
      returning v.city_id into corrected;
      if not found then continue; end if;
      if corrected is distinct from coalesce(f.candidate,f.linked) or not exists(
        select from public.venues v where v.id=f.entity and v.city_id=corrected
          and v.state is not distinct from coalesce(f.new_state,f.old_state) and not v.safety_gated
      ) then raise exception 'Location changed during correction'; end if;
      if f.new_state is not null and f.candidate is null and exists(
        select 1 from public.venues v join public.cities c on c.id=v.city_id
        where v.id=f.entity and api_private.city_link_state_receipt_conflicts(v.id,c.region_code)<>'[]'::jsonb
      ) then raise exception 'Explicit source state changed during correction'; end if;
      insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
      values ('venue',f.entity,'city_link_corrected','resolved',now(),jsonb_build_object(
        'rule',coalesce(f.proof,'region_polygon_v1'),'previous_city',f.previous_city,'previous_city_id',f.linked,'city_id',corrected,
        'previous_state',f.old_state,'state',coalesce(f.new_state,f.old_state),'evidence',f.evidence));
      delete from pg_temp.city_link_scan where entity=f.entity and kind=f.kind;
      if f.candidate is not null then moved:=moved+1; else normalized:=normalized+1; end if;
    exception when integrity_constraint_violation or raise_exception or lock_not_available then
      raise log 'City link review retained for % (%)',f.entity,sqlstate;
    end;
  end loop;

  -- One decision per identical import mapping, never per approximate distance.
  -- Group membership is part of the fingerprint. A new member reopens review.
  create temporary table mapping_groups on commit drop as
  with eligible as (
    select s.*,v.data_source provider from pg_temp.city_link_scan s
    join public.venues v on s.kind='venue' and v.id=s.entity
    join public.cities c on c.id=s.linked
    where s.issue='region conflict' and s.restricted and v.safety_gated and v.gated_location_private
      and v.city_id=c.id and v.city=c.name and v.state=s.old_state and v.country_id=c.country_id
      
      and v.address is null and v.city_raw is null and (
       (v.latitude=c.latitude and v.longitude=c.longitude)
       or (v.data_source='gays-cruising' and v.latitude between -90 and 90 and v.longitude between -180 and 180
        and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)<100
        and not exists(select from public.review_queue h where h.entity_type='venue' and h.entity_id=v.id
          and h.review_type='city_link_conflict' and h.status='pending'
          and h.details ?| array['manual_hold','manual_review_required','force_review','human_reviewed'])))
 
      and v.data_source not in ('unknown','')
    -- One provider mapping decision for identical historical state conflicts.
    -- All member IDs and all receipt hashes contribute to the group fingerprint.
    union all
    select s.*,x.provider from pg_temp.city_link_scan s
    cross join lateral (
      select min(r->>'source') provider from jsonb_array_elements(s.state_source_conflicts) r
      having count(distinct r->>'source')=1 and count(distinct r->>'asserted_region')=1
    ) x
    where s.issue='source region conflict' and s.expected is not null and nullif(x.provider,'') is not null
    union all
    select s.*,e.data_source from pg_temp.city_link_scan s
    join public.events e on s.kind='event' and e.id=s.entity
    join public.cities c on c.id=s.linked
    where s.issue in ('non settlement','region conflict') and not e.safety_gated
      and e.city_id=c.id and e.city=c.name and e.country_id=c.country_id
      and e.state is not distinct from s.old_state and e.venue_id is null
      and e.address is null and e.venue_name is null and (e.city_raw is null or e.city_raw=e.city)
      and e.latitude=c.latitude and e.longitude=c.longitude and e.data_source not in ('unknown','')
  )
  select kind,linked,issue,expected,old_state,restricted,provider,
    array_agg(entity order by entity) member_ids,
    md5(provider||string_agg(entity::text||evidence,',' order by entity)) fingerprint
  from eligible a where not exists (
    select from public.review_queue r where r.review_type='city_link_conflict'
    and r.entity_type=a.kind and r.entity_id=a.entity and r.details->>'evidence'=a.evidence
    and r.status in ('resolved','rejected') and not r.details ? 'auto_closed')
  
  group by kind,linked,issue,expected,old_state,restricted,provider,
    case when kind='venue' and restricted and issue='region conflict' then evidence end
  having count(*)>1;

  delete from pg_temp.city_link_scan s using pg_temp.mapping_groups g
    where g.kind=s.kind and s.entity=any(g.member_ids);
  create temporary table city_link_tasks on commit drop as
    select kind,entity,issue,linked,expected,restricted,evidence,
      jsonb_strip_nulls(jsonb_build_object('source_state_conflicts',state_source_conflicts)) extra from pg_temp.city_link_scan
    union all
    select 'city',linked,issue,linked,expected,restricted,fingerprint,
      jsonb_build_object('mapping_source',provider,'member_type',kind,'member_count',cardinality(member_ids),
        'member_ids',member_ids) from pg_temp.mapping_groups;

  update public.review_queue q set status='resolved',resolved_at=now(),
    details=q.details||jsonb_build_object('auto_closed','evidence_changed')
  where q.review_type='city_link_conflict' and q.status='pending'
    and not exists(select from pg_temp.city_link_tasks s where s.kind=q.entity_type and s.entity=q.entity_id
      and s.evidence=q.details->>'evidence');
  get diagnostics closed=row_count;

  insert into public.review_queue(entity_type,entity_id,review_type,details)
  select s.kind,s.entity,'city_link_conflict',jsonb_strip_nulls(jsonb_build_object(
    'title',initcap(s.kind)||' · '||c.name,'reason',s.issue,'city_id',s.linked,
    'linked_city',c.name,'linked_region',c.region_code,'expected_region',s.expected,
    'evidence',s.evidence,'restricted',s.restricted,'hard_blocker',true))||s.extra
  from pg_temp.city_link_tasks s join public.cities c on c.id=s.linked
  where not exists(select from public.review_queue q where q.review_type='city_link_conflict'
    and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
    and not q.details ? 'auto_closed'
    and (not q.details ? 'postal_context_v1'
         or q.details->>'postal_context_v1'=api_private.distance_postal_context(s.kind,s.entity)));
  get diagnostics queued=row_count;
  drop table pg_temp.city_link_tasks,pg_temp.mapping_groups,pg_temp.city_link_scan;
  return jsonb_build_object('relinked',moved,'normalized',normalized,'queued',queued,'closed',closed);
end
$function$

