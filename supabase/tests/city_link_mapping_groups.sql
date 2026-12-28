-- Transactional full-directory integration test. Includes protected content and repeat runs.
begin;
set local statement_timeout='240s';
do $checks$
declare first_pass jsonb; second_pass jsonb;
begin
  first_pass:=api_private.reconcile_city_links();
  if first_pass ? 'busy' then raise exception 'Reconciliation already running'; end if;
  if exists (
    select from public.review_queue r join public.venues v on r.entity_id=v.id
    where r.review_type='city_link_corrected' and r.created_at>=transaction_timestamp()
      and (v.safety_gated or v.city_id::text is distinct from r.details->>'city_id'
        or v.state is distinct from r.details->>'state')
  ) then raise exception 'Unexpected protected or inconsistent edit'; end if;
  if exists (
    select from public.review_queue r left join public.admin_review_src_general_review src on src.id=r.id
    where r.review_type='city_link_conflict' and r.status='pending' and r.details ? 'member_count'
      and (src.id is null or src.subtitle not like '%shared mapping only%'
        or jsonb_array_length(r.details->'member_ids')<>(r.details->>'member_count')::int
        or (r.details->>'member_count')::int<2 or r.details ?| array['latitude','longitude','address'])
  ) then raise exception 'Invalid group presentation'; end if;
  if exists (
    select member from public.review_queue r,
      lateral jsonb_array_elements_text(coalesce(r.details->'member_ids',jsonb_build_array(r.entity_id))) member
    where r.review_type='city_link_conflict' and r.status='pending'
    group by coalesce(r.details->>'member_type',r.entity_type),member having count(*)>1
  ) then raise exception 'Duplicated review member'; end if;
  if exists (
    select from public.review_queue r join public.venues v on r.entity_id=v.id
    join public.cities c on c.id=v.city_id
    where r.review_type='city_link_corrected' and r.created_at>=transaction_timestamp()
      and r.details->>'rule'='unanimous_city_receipt'
      and (v.gated_location_private or c.country_id<>v.country_id
        or public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)>=8000
        or api_private.city_link_state_receipt_conflicts(v.id,c.region_code)<>'[]'::jsonb
        or not exists (select from public.venue_sources z where z.venue_id=v.id
          and lower(trim(z.payload#>>'{normalized,location,city}')) in (lower(c.name),lower(c.name_en))))
  ) then raise exception 'City correction lacks matching import evidence'; end if;
  if exists (
    select from public.review_queue r
    cross join lateral jsonb_array_elements_text(r.details->'member_ids') m(id)
    join public.venues v on v.id=m.id::uuid
    where r.review_type='city_link_conflict' and r.status='pending'
      and r.details->>'reason'='source region conflict'
      and (r.details->>'member_type'<>'venue' or v.city_id<>r.entity_id or v.safety_gated
        or v.gated_location_private or api_private.city_link_state_receipt_conflicts(
          v.id,r.details->>'linked_region')='[]'::jsonb)
  ) then raise exception 'Inconsistent source-region group'; end if;
  second_pass:=api_private.reconcile_city_links();
  if second_pass<>'{"closed":0,"queued":0,"relinked":0,"normalized":0}'::jsonb then
    raise exception 'Unexpected repeat changes %',second_pass;
  end if;
end
$checks$;
rollback;
