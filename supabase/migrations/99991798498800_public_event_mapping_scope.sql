-- The daily integrity scan stores an immutable group membership/fingerprint.
-- A manual event relink can make that snapshot stale before the next scan.
-- Expose only a bounded aggregate of the original public event members and
-- fail closed on a stale terminal decision; do not rewrite, close or split
-- groups, run the full scan, or inspect restricted venue groups.
create or replace function api_private.public_event_mapping_group(p_details jsonb)
returns boolean language sql immutable set search_path='' as $fn$
 select coalesce(p_details->'restricted'='false'::jsonb
  and p_details->>'member_type'='event'
  and p_details->>'reason' in ('non settlement','region conflict')
  and (p_details ? 'member_ids' or p_details ? 'member_count'),false)
$fn$;
revoke all on function api_private.public_event_mapping_group(jsonb) from public,anon,authenticated;

create or replace function api_private.public_event_mapping_scope(p_city_id uuid,p_details jsonb,p_lock boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 ids uuid[]; n integer; safe_n integer; linked_n integer; mapping_n integer; current_fingerprint text;
 is_current boolean; linked_city record; provider text; original_reason text;
begin
 if not api_private.public_event_mapping_group(p_details) then return null;end if;
 if p_details->>'city_id' is distinct from p_city_id::text
    or jsonb_typeof(p_details->'member_ids') is distinct from 'array'
    or coalesce(p_details->>'member_count','') !~ '^[0-9]{1,4}$'
    or coalesce(p_details->>'evidence','') !~ '^[a-f0-9]{32}$'
    or nullif(p_details->>'mapping_source','') is null then
  return jsonb_build_object('assessment','unavailable','evidence_current',false);end if;
 n:=(p_details->>'member_count')::integer;
 if n<2 or n>1000 or jsonb_array_length(p_details->'member_ids')<>n
    or exists(select 1 from jsonb_array_elements_text(p_details->'member_ids') x
      where x is null or x !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
  return jsonb_build_object('assessment','unavailable','evidence_current',false);end if;
 select array_agg(distinct x::uuid order by x::uuid) into ids from jsonb_array_elements_text(p_details->'member_ids') x;
 if cardinality(ids)<>n then return jsonb_build_object('assessment','unavailable','evidence_current',false);end if;
 provider:=p_details->>'mapping_source';original_reason:=p_details->>'reason';

 -- Only on the decision path: hold the city and the currently public
 -- original members until the decision commits. NOWAIT fails closed rather
 -- than deadlocking against an event editor holding the member first.
 if p_lock then
  perform 1 from public.cities c where c.id=p_city_id for share nowait;
  perform e.id from public.events e where e.id=any(ids) and e.is_public
    and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
    order by e.id for share nowait;
 end if;

 select c.id,c.name,c.region_name,c.region_code,c.country_id,c.latitude,c.longitude,
    c.field_provenance#>>'{city_place_audit,status}' as city_place_status,k.code
   into linked_city
   from public.cities c join public.countries k on k.id=c.country_id
  where c.id=p_city_id and c.duplicate_of_id is null;

 -- Never select coordinates, addresses or source details from a restricted,
 -- merged, deleted or nonpublic member. The only output is aggregate counts.
 with public_members as materialized (
   select e.id,e.city_id,e.country_id,e.state,e.city,e.city_raw,e.venue_id,e.address,e.venue_name,
    e.latitude,e.longitude,e.data_source,e.safety_gated
   from public.events e where e.id=any(ids) and e.is_public
    and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
 ), mapped as materialized (
   select e.*,case when nullif(trim(e.state),'') is not null and linked_city.region_code is not null
    then public.resolve_region_code(linked_city.code,e.state) end wanted
   from public_members e where e.city_id=p_city_id and linked_city.id is not null
    and e.city=linked_city.name and e.country_id=linked_city.country_id
    and e.venue_id is null and e.address is null and e.venue_name is null
    and (e.city_raw is null or e.city_raw=e.city) and e.latitude=linked_city.latitude
    and e.longitude=linked_city.longitude and e.data_source=provider
    and linked_city.region_code is not distinct from p_details->>'linked_region'
 ), eligible as (
   select e.id,md5(concat_ws('|',e.city_id,e.country_id,original_reason,e.state,e.city,
    linked_city.region_code,e.wanted,e.latitude::float8,e.longitude::float8,e.safety_gated)) evidence
   from mapped e where e.wanted is not distinct from p_details->>'expected_region'
    and (case
      when linked_city.city_place_status='reference_only' then 'non settlement'
      when lower(trim(e.state))<>lower(coalesce(linked_city.region_name,''))
        and e.wanted<>linked_city.region_code
        and e.wanted<>coalesce(public.geo_subdivision_root(linked_city.region_code),linked_city.region_code)
        and case when linked_city.code='AR' and linked_city.region_code='AR-C' and e.wanted='AR-B'
          then not api_private.city_link_gaycities_capital_hint_ambiguous(e.id) else true end
       then 'region conflict'
     end)=original_reason
 )
 select (select count(*) from public_members),
        (select count(*) from public_members where city_id=p_city_id),
        (select count(*) from eligible),
        (select md5(provider||string_agg(id::text||evidence,',' order by id)) from eligible)
   into safe_n,linked_n,mapping_n,current_fingerprint;
 is_current:=mapping_n=n and current_fingerprint is not distinct from p_details->>'evidence';
 return jsonb_build_object('assessment',case when is_current then 'current' else 'changed' end,
   'original_count',n,'still_linked_count',linked_n,'changed_link_count',safe_n-linked_n,
   'unavailable_count',n-safe_n,'current_mapping_count',mapping_n,'evidence_current',is_current);
end
$fn$;
revoke all on function api_private.public_event_mapping_scope(uuid,jsonb,boolean) from public,anon,authenticated;

-- Read-only admin endpoint, never a member-list or reconciliation RPC.
create or replace function api_private.get_public_event_mapping_group_scope(p_review_id uuid,p_expected_evidence text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q record;
begin
 if auth.uid() is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
  raise exception 'Admin account required' using errcode='42501';end if;
 select s.entity_id,s.details into q from public.review_queue s
 where s.id=p_review_id and s.review_type='city_link_conflict' and s.entity_type='city'
  and s.status='pending' and api_private.public_event_mapping_group(s.details);
 if not found then return null;end if;
 if q.details->>'evidence' is distinct from p_expected_evidence then
  return jsonb_build_object('assessment','unavailable','evidence_current',false);end if;
 return api_private.public_event_mapping_scope(q.entity_id,q.details,false);
end
$fn$;
revoke all on function api_private.get_public_event_mapping_group_scope(uuid,text) from public,anon;
grant execute on function api_private.get_public_event_mapping_group_scope(uuid,text) to authenticated;
create or replace function public.get_public_event_mapping_group_scope(p_review_id uuid,p_expected_evidence text)
returns jsonb language sql security invoker set search_path='' as $fn$
 select api_private.get_public_event_mapping_group_scope(p_review_id,p_expected_evidence)
$fn$;
revoke all on function public.get_public_event_mapping_group_scope(uuid,text) from public,anon;
grant execute on function public.get_public_event_mapping_group_scope(uuid,text) to authenticated;

-- Guard all normal terminal actions, not only this particular UI. The
-- existing trusted scheduled scan can still retire an obsolete fingerprint
-- and create its own new group; human decisions cannot spoof auto_closed.
create or replace function api_private.guard_public_event_mapping_group_decision()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare scope jsonb;
begin
 if old.review_type<>'city_link_conflict' or old.entity_type<>'city'
    or old.status<>'pending' or new.status='pending'
    or not api_private.public_event_mapping_group(old.details) then return new;end if;
 if auth.uid() is null and new.resolved_by is null and new.status='resolved'
    and new.details->>'auto_closed'='evidence_changed' then return new;end if;
 begin
  scope:=api_private.public_event_mapping_scope(old.entity_id,old.details,true);
 exception when lock_not_available then
  raise exception 'Mapping member is being edited; refresh the review.' using errcode='PT409';
 end;
 if not coalesce((scope->>'evidence_current')::boolean,false) then
  raise exception 'Original mapping membership or evidence has changed; wait for the mapping scan and refresh.' using errcode='PT409';
 end if;
 return new;
end
$fn$;
revoke all on function api_private.guard_public_event_mapping_group_decision() from public,anon,authenticated;
drop trigger if exists guard_public_event_mapping_group_decision on public.review_queue;
create trigger guard_public_event_mapping_group_decision before update of status on public.review_queue
for each row execute function api_private.guard_public_event_mapping_group_decision();
