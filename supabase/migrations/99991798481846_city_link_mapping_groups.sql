-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991798481846 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Authoritative city identity plus independent admin1 and GeoNames evidence.
with corrections(qid,gid,old_region,new_region,source_url) as (values
  ('Q6477',2853572,'DE-BW','DE-SN','https://www.pirna.de/leben-in-pirna/mobilitaet-verkehr/verkehrsanbindung/'),
  ('Q11746',1791247,'CN-HE','CN-HB','https://english.wuhan.gov.cn/overview4of4wuhan/geography/202110/t20211026_1819195.shtml')
)
update public.cities c set region_code=x.new_region, region_name=s.name,updated_at=now(),
  geonames_id=g.id,field_provenance=coalesce(c.field_provenance,'{}')||jsonb_build_object(
    'city_region_review',jsonb_build_object('previous_region',x.old_region,'source',x.source_url,
    'geonames_id',g.id,'region',s.code,'checked_at',now()))
from corrections x join public.geonames_places g on g.id=x.gid
join public.geo_subdivisions s on s.code=x.new_region and s.fips_code=g.admin1 and s.country_code=g.country_code
join public.countries k on k.code=g.country_code
where c.wikidata_qid=x.qid and c.name=g.name and c.country_id=k.id and c.region_code=x.old_region
  and c.duplicate_of_id is null and coalesce(c.geonames_id,g.id)=g.id
  and public.haversine_m(c.latitude,c.longitude,g.latitude::numeric,g.longitude::numeric)<4000
  and (select p.region_code from public.city_region_polygon_lookup(k.code,
    extensions.st_setsrid(extensions.st_makepoint(c.longitude::float8,c.latitude::float8),4326)) p)=s.code;

-- Compare each source record once. Spots mirror venues and organizations.
-- Regional references are valid topics and birth places, but not settlements.
create or replace function api_private.city_link_conflicts()
returns table(kind text, entity uuid, linked uuid, issue text, expected text, candidate uuid,
  old_state text, new_state text, restricted boolean, evidence text)
language sql stable set search_path = pg_catalog, public, extensions as $audit$
with records as materialized (
  select 'cruise_port' as src,v.id,v.city_id,null::uuid country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,false gated from public.cruise_ports v
  union all
  select 'event' as src,v.id,v.city_id,v.country_id country_id,v.state hint,v.city label,v.latitude lat,v.longitude lng,v.safety_gated gated from public.events v where v.duplicate_of_id is null
  union all
  select 'festival' as src,v.id,v.city_id,v.country_id country_id,null::text hint,v.city label,v.latitude lat,v.longitude lng,false gated from public.festivals v
  union all
  select 'geo_source' as src,v.id,v.city_id,v.country_id country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,false gated from public.geo_sources v
  union all
  select 'guide' as src,v.id,v.city_id,null::uuid country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,v.safety_gated gated from public.guides v
  union all
  select 'hotel' as src,v.id,v.city_id,v.country_id country_id,v.state hint,v.city label,v.latitude lat,v.longitude lng,v.safety_gated gated from public.hotels v where v.duplicate_of_id is null
  union all
  select 'milestone' as src,v.id,v.city_id,v.country_id country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,v.safety_gated gated from public.milestones v where v.duplicate_of_id is null
  union all
  select 'news_article_city' as src,v.id,v.city_id,null::uuid country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,false gated from public.news_article_cities v
  union all
  select 'organization' as src,v.id,v.city_id,v.country_id country_id,v.state hint,v.city_raw label,v.latitude lat,v.longitude lng,v.safety_gated gated from public.organizations v where v.duplicate_of_id is null
  union all
  select 'personality' as src,v.id,v.city_id,v.country_id country_id,null::text hint,null::text label,null::numeric lat,null::numeric lng,false gated from public.personalities v where v.duplicate_of_id is null
  union all
  select 'village' as src,v.id,v.city_id,v.country_id country_id,null::text hint,null::text label,v.latitude lat,v.longitude lng,v.safety_gated gated from public.queer_villages v where v.duplicate_of_id is null
  union all
  select 'venue_event_staging' as src,v.id,v.city_id,v.country_id country_id,v.state hint,v.city label,v.latitude lat,v.longitude lng,false gated from public.venue_event_staging v
  union all
  select 'venue' as src,v.id,v.city_id,v.country_id country_id,v.state hint,v.city label,v.latitude lat,v.longitude lng,v.safety_gated gated from public.venues v where v.duplicate_of_id is null
), cities_checked as materialized (
  select c.id,c.name,c.country_id,c.region_name,c.region_code,c.latitude,c.longitude,
    c.duplicate_of_id,c.geonames_id,k.code,
    coalesce(c.field_provenance#>>'{city_place_audit,status}'='reference_only',false) as reference_only
  from public.cities c join public.countries k on k.id=c.country_id
), hints as materialized (
  select distinct c.code,r.hint from records r join cities_checked c on c.id=r.city_id
  where nullif(trim(r.hint),'') is not null and c.region_code is not null

), codes as materialized (
  select code,hint,public.resolve_region_code(code,hint) as wanted from hints
), flagged as materialized (
  select r.*,c.code,c.name,c.region_name,c.region_code,c.geonames_id,c.latitude clat,c.longitude clng,
    h.wanted,case
      when c.duplicate_of_id is not null then 'merged city'
      when r.country_id<>c.country_id and not public.geo_countries_equivalent(k.code,c.code) then 'country conflict'
      when c.reference_only and r.src not in ('personality','news_article_city','milestone','guide','geo_source') then 'non settlement'
      when lower(trim(r.hint))<>lower(coalesce(c.region_name,'')) and h.wanted<>c.region_code and h.wanted<>coalesce(public.geo_subdivision_root(c.region_code),c.region_code) then 'region conflict'
      when r.lat is not null and r.lng is not null and (r.lat<>0 or r.lng<>0)
        and (abs(r.lat-c.latitude)>.25 or abs(r.lng-c.longitude)>.25) and public.haversine_m(r.lat::numeric,r.lng::numeric,c.latitude,c.longitude)>30000 then 'distant city'
    end problem
  from records r join cities_checked c on c.id=r.city_id
  left join public.countries k on k.id=r.country_id
  left join codes h on h.code=c.code and r.hint=h.hint
), checked as materialized (
  select f.*,case when f.code='MX' and p.polygon_code='MX-DIF' and p.polygon_country='MX'
    then 'MX-CMX' else p.region_code end polygon from flagged f
  left join lateral public.city_region_polygon_lookup(f.code,st_setsrid(st_makepoint(f.lng::float8,f.lat::float8),4326)) p
    on true
  where problem is not null and src='venue' and not gated and lat between -90 and 90 and lng between -180 and 180
    and (lat<>clat or lng<>clng) and problem in ('region conflict','non settlement','distant city')
), fixes as (
  select x.id,case when count(t.id)=1 then (array_agg(t.id))[1] end as target,
    case when x.problem='region conflict' and x.polygon=x.region_code and x.geonames_id is not null
      and public.haversine_m(x.lat::numeric,x.lng::numeric,x.clat,x.clng)<10000 and lower(trim(x.label))=lower(x.name)
      and public.resolve_region_code(x.code,x.region_name)=x.region_code then x.region_name end as corrected
  from checked x left join cities_checked t on t.country_id=x.country_id and t.id<>x.city_id
    and t.duplicate_of_id is null and not t.reference_only and lower(t.name)=lower(trim(x.label))
    and t.region_code=x.polygon and x.wanted=x.polygon
    and public.haversine_m(x.lat::numeric,x.lng::numeric,t.latitude,t.longitude)<10000
    and public.haversine_m(x.lat::numeric,x.lng::numeric,x.clat,x.clng)>30000
  group by x.id,x.problem,x.polygon,x.region_code,x.geonames_id,x.lat,x.lng,x.clat,x.clng,x.label,x.name,x.code,x.region_name
)
select f.src,f.id,f.city_id,f.problem,f.wanted,a.target,f.hint,a.corrected,f.gated,
  md5(concat_ws('|',f.city_id,f.country_id,f.problem,f.hint,f.label,f.region_code,f.wanted,f.lat,f.lng,f.gated))
from flagged f left join fixes a on f.src='venue' and f.id=a.id where f.problem is not null
union all
select 'city',c.id,c.id,
  case when k.code<>p.polygon_country then 'city country boundary' else 'city region boundary' end,
  coalesce(p.region_code,p.polygon_country),null::uuid,c.region_name,null::text,false,
  md5(concat_ws('|',c.id,k.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country))
from public.cities c join public.countries k on k.id=c.country_id cross join lateral public.city_region_polygon_lookup(k.code,extensions.st_setsrid(extensions.st_makepoint(c.longitude::float8,c.latitude::float8),4326)) p
where c.duplicate_of_id is null and c.latitude between -90 and 90 and c.longitude between -180 and 180 and c.shell_status<>'ghost' and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
  and ((p.region_code<>c.region_code and coalesce(public.geo_subdivision_root(c.region_code),c.region_code)<>p.region_code) or (p.polygon_country<>k.code and not geo_countries_equivalent(k.code,p.polygon_country)))
-- Only registered municipal evidence for the unchanged point can overrule a coarse country polygon.
and (p.polygon_country<>k.code and exists(
  select from public.geo_cms_verifications vf where vf.place_id=c.id and vf.status='verified'
  and vf.fingerprint=public.geo_cms_fingerprint(c.id)
  and vf.checks->>'country_code'=k.code and vf.checks->>'country_match'='true'
  and vf.checks->>'identity_verified'='true' and vf.checks->>'coordinates_verified'='true'
  and vf.checks->>'parent_verified'='true'
)) is not true
-- Natural Earth is generalized at borders. Prefer a named settlement within
-- 2 km in the claimed subdivision, never use this to waive a country conflict.
and (p.polygon_country=k.code and p.region_code<>c.region_code and exists (
  select from public.geo_subdivisions sd join public.geonames_places g
    on g.country_code=sd.country_code and g.name=c.name
  where sd.code=c.region_code and sd.country_code=k.code
    and (case when k.code='US' then sd.code='US-'||g.admin1 else sd.fips_code=g.admin1 end)
    and (c.geonames_id is null or g.id=c.geonames_id)
    and public.haversine_m(c.latitude,c.longitude,g.latitude::numeric,g.longitude::numeric)<=2000
)) is not true
$audit$;

revoke all on function api_private.city_link_conflicts() from public,anon,authenticated;

-- Only source rows that still match the scan can be changed. Failed writes
-- (e.g. a locked record) remain reviewable. Never include points in the queue.
create or replace function api_private.reconcile_city_links()
returns jsonb language plpgsql set search_path = pg_catalog, public as $run$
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

  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s
    where (s.candidate is not null or s.new_state is not null)
    and not exists(select from public.review_queue q where q.review_type='city_link_conflict'
      and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
      and q.status in ('rejected','resolved') and not q.details ? 'auto_closed')
    order by s.entity
  loop
    begin
      update public.venues v set city_id=coalesce(f.candidate,v.city_id),
        city=case when f.proof is not null then (select name from public.cities where id=f.candidate) else v.city end,
        state=coalesce(f.new_state,v.state),updated_at=now()
      from public.cities c
      where v.id=f.entity and not v.safety_gated and v.city_id=f.linked and v.duplicate_of_id is null
        and c.id=v.city_id and c.duplicate_of_id is null and v.country_id=c.country_id
        and v.updated_at<=transaction_timestamp()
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
      and v.latitude=c.latitude and v.longitude=c.longitude and v.address is null and v.city_raw is null
      and v.data_source not in ('unknown','')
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
  group by kind,linked,issue,expected,old_state,restricted,provider having count(*)>1;

  delete from pg_temp.city_link_scan s using pg_temp.mapping_groups g
    where g.kind=s.kind and s.entity=any(g.member_ids);
  create temporary table city_link_tasks on commit drop as
    select kind,entity,issue,linked,expected,restricted,evidence,'{}'::jsonb extra from pg_temp.city_link_scan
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
    and not q.details ? 'auto_closed');
  get diagnostics queued=row_count;
  drop table pg_temp.city_link_tasks,pg_temp.mapping_groups,pg_temp.city_link_scan;
  return jsonb_build_object('relinked',moved,'normalized',normalized,'queued',queued,'closed',closed);
end
$run$;

revoke all on function api_private.reconcile_city_links() from public,anon,authenticated;

-- Keep the city editor link and describe the scope before any group decision.
do $view$
declare d text:=pg_get_viewdef('public.admin_review_src_general_review'::regclass,true);
  original text:=$old$replace(lower(s.review_type), '_'::text, ' '::text) AS subtitle$old$;
begin
  if strpos(d,original)=0 then raise exception 'General review contract changed'; end if;
  execute 'create or replace view public.admin_review_src_general_review with (security_invoker=true) as '||
  replace(d,original,$new$case when s.review_type='city_link_conflict' then
    concat_ws(' · ',s.details->>'reason',s.details->>'linked_region',s.details->>'expected_region',
      case when s.details ? 'member_count' then concat(s.details->>'member_count',' ',s.details->>'member_type',' records from ',s.details->>'mapping_source',' (shared mapping only)') end)
    else replace(lower(s.review_type),'_',' ') end as subtitle$new$);
end
$view$;
