-- Extend the current resolver in place. Keep rights, manual decisions and protected-location guards.
do $patch$
declare d text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure); r record;
begin
  for r in select * from (values
    ($a$  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s$a$, $b$  -- Recheck state-only repairs made before receipt protection was introduced.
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
$b$),
    ($a$    union all
    select s.*,e.data_source from pg_temp.city_link_scan s$a$, $b$    -- One provider mapping decision for identical historical state conflicts.
    -- All member IDs and all receipt hashes contribute to the group fingerprint.
    union all
    select s.*,x.provider from pg_temp.city_link_scan s
    cross join lateral (
      select min(r->>'source') provider from jsonb_array_elements(s.state_source_conflicts) r
      having count(distinct r->>'source')=1 and count(distinct r->>'asserted_region')=1
    ) x
    where s.issue='source region conflict' and s.expected is not null and nullif(x.provider,'') is not null
$b$)
  ) pairs(anchor,addition) loop
    if strpos(d,r.addition)>0 then continue; end if;
    if length(d)-length(replace(d,r.anchor,''))<>length(r.anchor) then
      raise exception 'Unexpected city-link reconciler definition';
    end if;
    d:=replace(d,r.anchor,r.addition||r.anchor);
  end loop;
  execute d;
end
$patch$;
