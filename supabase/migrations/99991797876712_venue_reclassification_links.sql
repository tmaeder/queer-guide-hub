-- Review a narrow, streetless cohort before linking a retired venue.
create view public.venue_reclassification_candidates with (security_invoker=true) as
select v.id,v.name,v.slug,v.city_id,v.country_id,v.city,v.country,
  case when v.name ~* '\m(festival|parade|ski[[:space:]-]+week|cruise)\M'
       then 'event_series' else 'organization' end as suggested_type
from public.venues v
where v.duplicate_of_id is null and v.review_status is distinct from 'archived'
  and v.safety_gated is not true
  and nullif(btrim(v.street),'') is null and nullif(btrim(v.house_number),'') is null
  and nullif(btrim(v.address_extra),'') is null
  and (nullif(btrim(v.address),'') is null or lower(btrim(v.address))=lower(btrim(v.city)))
  and v.name ~* '\m(pride|csd|festival|parade|ski[[:space:]-]+week|cruise)\M';

revoke all on public.venue_reclassification_candidates from public,anon,authenticated;
grant select on public.venue_reclassification_candidates to service_role;

create table public.venue_reclassification_links (
  venue_id uuid primary key references public.venues(id),
  old_slug text unique,
  organization_id uuid references public.organizations(id),
  festival_id uuid references public.festivals(id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(organization_id,festival_id)=1)
);
alter table public.venue_reclassification_links enable row level security;
revoke all on public.venue_reclassification_links from public,anon,authenticated;
grant select,insert on public.venue_reclassification_links to service_role;
create policy venue_reclassification_service on public.venue_reclassification_links
  for all to service_role using (true) with check (true);

create function public.apply_venue_reclassification(
  p_venue_id uuid,p_expected_name text,p_target_type text,p_target_id uuid,p_apply boolean default false
) returns jsonb language plpgsql set search_path = '' as $$
declare
  venue public.venues%rowtype;
  existing public.venue_reclassification_links%rowtype;
  disposition jsonb;
begin
  if p_apply is distinct from true then raise exception 'Venue reclassification requires explicit apply'; end if;
  select * into strict venue from public.venues where id=p_venue_id for update;
  select * into existing from public.venue_reclassification_links where venue_id=p_venue_id;
  if found then
    if venue.review_status='archived' and (
      (p_target_type='organization' and existing.organization_id=p_target_id)
      or (p_target_type='event_series' and existing.festival_id=p_target_id)
    ) then return jsonb_build_object('ok',true,'status','already_linked'); end if;
    raise exception 'Venue already has a reclassification decision';
  end if;

  if venue.name is distinct from p_expected_name or not exists (
    select 1 from public.venue_reclassification_candidates c where c.id=venue.id
  ) then raise exception 'Venue changed from reviewed candidate'; end if;

  if p_target_type='organization' then
    if not exists (
      select 1 from public.organizations o where o.id=p_target_id and o.status='active'
        and o.duplicate_of_id is null and o.safety_gated is not true and o.slug is not null
        and (venue.city_id is null or venue.city_id=o.city_id)
        and (venue.country_id is null or venue.country_id=o.country_id)
    ) then raise exception 'Organization must be active and match the reviewed geography'; end if;
  elsif p_target_type='event_series' then
    if not exists (
      select 1 from public.festivals f where f.id=p_target_id and f.listed and f.merged_into_id is null
        and not public.location_is_high_risk(f.country_id,f.city_id) and f.slug is not null
        and (venue.city_id is null or venue.city_id=f.city_id)
        and (venue.country_id is null or venue.country_id=f.country_id)
    ) then raise exception 'Festival must be listed and match the reviewed geography'; end if;
  else
    raise exception 'Expected organization or event_series';
  end if;

  disposition := public.decide_venue_nonvenue(p_venue_id,true,'Reviewed non-venue reclassification',false);
  if disposition->>'ok' is distinct from 'true' then return disposition; end if;

  insert into public.venue_reclassification_links (venue_id,old_slug,organization_id,festival_id)
  values (p_venue_id,case when venue.review_status='approved' then venue.slug end,
    case when p_target_type='organization' then p_target_id end,
    case when p_target_type='event_series' then p_target_id end);
  return jsonb_build_object('ok',true,'status','linked');
end;
$$;
revoke all on function public.apply_venue_reclassification(uuid,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.apply_venue_reclassification(uuid,text,text,uuid,boolean) to service_role;

-- Public redirect lookup exposes only approved old slugs and visible targets.
-- It intentionally resolves the current target slug from the durable target ID.
create view public.venue_reclassification_redirects with (security_barrier=true) as
select r.old_slug,'organizations'::text as target_kind,o.slug as target_slug
from public.venue_reclassification_links r
join public.venues v on v.id=r.venue_id
join public.organizations o on o.id=r.organization_id
where r.old_slug is not null and v.review_status='archived' and v.safety_gated is not true
  and o.status='active' and o.duplicate_of_id is null and o.safety_gated is not true and o.slug is not null
union all
select r.old_slug,'festivals',f.slug
from public.venue_reclassification_links r
join public.venues v on v.id=r.venue_id
join public.festivals f on f.id=r.festival_id
where r.old_slug is not null and v.review_status='archived' and v.safety_gated is not true
  and f.listed and f.merged_into_id is null
  and not public.location_is_high_risk(f.country_id,f.city_id) and f.slug is not null;

revoke all on public.venue_reclassification_redirects from public,anon,authenticated;
grant select on public.venue_reclassification_redirects to anon,authenticated,service_role;
