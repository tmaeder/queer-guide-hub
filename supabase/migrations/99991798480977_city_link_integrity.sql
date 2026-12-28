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
  select f.*,p.region_code polygon from flagged f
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

  for f in select s.* from pg_temp.city_link_scan s
    where (s.candidate is not null or s.new_state is not null)
    and not exists(select from public.review_queue q where q.review_type='city_link_conflict'
      and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
      and q.status in ('rejected','resolved') and not q.details ? 'auto_closed')
    order by s.entity
  loop
    begin
      update public.venues v set city_id=coalesce(f.candidate,v.city_id),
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
        'rule','region_polygon_v1','previous_city_id',f.linked,'city_id',corrected,
        'previous_state',f.old_state,'state',coalesce(f.new_state,f.old_state),'evidence',f.evidence));
      delete from pg_temp.city_link_scan where entity=f.entity and kind=f.kind;
      if f.candidate is not null then moved:=moved+1; else normalized:=normalized+1; end if;
    exception when integrity_constraint_violation or raise_exception or lock_not_available then
      raise log 'City link review retained for % (%)',f.entity,sqlstate;
    end;
  end loop;

  update public.review_queue q set status='resolved',resolved_at=now(),
    details=q.details||jsonb_build_object('auto_closed','evidence_changed')
  where q.review_type='city_link_conflict' and q.status='pending'
    and not exists(select from pg_temp.city_link_scan s where s.kind=q.entity_type and s.entity=q.entity_id
      and s.evidence=q.details->>'evidence');
  get diagnostics closed=row_count;

  insert into public.review_queue(entity_type,entity_id,review_type,details)
  select s.kind,s.entity,'city_link_conflict',jsonb_strip_nulls(jsonb_build_object(
    'title',initcap(s.kind)||' · '||c.name,'reason',s.issue,'city_id',s.linked,
    'linked_city',c.name,'linked_region',c.region_code,'expected_region',s.expected,
    'evidence',s.evidence,'restricted',s.restricted,'hard_blocker',true))
  from pg_temp.city_link_scan s join public.cities c on c.id=s.linked
  where not exists(select from public.review_queue q where q.review_type='city_link_conflict'
    and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
    and not q.details ? 'auto_closed');
  get diagnostics queued=row_count;
  drop table pg_temp.city_link_scan;
  return jsonb_build_object('relinked',moved,'normalized',normalized,'queued',queued,'closed',closed);
end
$run$;
revoke all on function api_private.reconcile_city_links() from public,anon,authenticated;


-- Preserve the deployed matching logic and existing permissions. A match must
-- also respect an explicit region, including the single-candidate fallback.
do $patch$
declare
  d text; before_text text; after_text text;
begin
  d:=pg_get_functiondef('public.city_region_pick(uuid[],text,numeric,numeric,boolean)'::regprocedure);
  foreach before_text in array array['v_exact','v_one','v_unc'] loop
    after_text:=format($guard$if exists(select from public.cities c where c.id=%s and (
        c.field_provenance#>>'{city_place_audit,status}'='reference_only'
        or (p_region_code is not null and c.region_code<>p_region_code
          and coalesce(public.geo_subdivision_root(c.region_code),c.region_code)<>p_region_code))) then
        return query select null::uuid,'ambiguous'::text; return;
      end if;
      $guard$,before_text);
    before_text:='return query select '||before_text||', ''match''::text;';
    if strpos(d,before_text)=0 then raise exception 'Unexpected region selector'; end if;
    if strpos(d,after_text)=0 then d:=replace(d,before_text,after_text||before_text); end if;
  end loop;
  execute d;

  d:=pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure);
  before_text:=$a$p_item #>> '{meta,review_type}' = 'city_map_coordinates_unresolved'$a$;
  after_text:=$a$p_item #>> '{meta,review_type}' in ('city_map_coordinates_unresolved','city_link_conflict')$a$;
  d:=replace(d,before_text,after_text);
  if strpos(d,after_text)=0 then raise exception 'Review routing changed'; end if;
  execute d;

  d:=pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  before_text:=$a$coalesce(wl.item #>> '{meta,review_type}', '') <> 'city_map_coordinates_unresolved'$a$;
  after_text:=$a$coalesce(wl.item #>> '{meta,review_type}', '') not in ('city_map_coordinates_unresolved','city_link_conflict')$a$;
  d:=replace(d,before_text,after_text);
  if strpos(d,after_text)=0 then raise exception 'Review fallback changed'; end if;
  execute d;
end
$patch$;

select cron.schedule('city-link-integrity','23 3 * * *',
  $job$set lock_timeout='3s'; set statement_timeout='4min'; select api_private.reconcile_city_links();$job$);

