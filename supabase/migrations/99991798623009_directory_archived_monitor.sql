-- Only public, unclaimed directory entries. Re-check identity and evidence at
-- write time so late responses cannot decide changed or manually handled cases.
create or replace function public.directory_review_candidates()
returns table(review_id uuid, entity_id uuid, kind text, name text, city text, website text,
              evidence text, recent_events boolean, last_research text, country_code text, country_name text, address text, recent_activity boolean)
language sql stable security invoker set search_path='' as $$
  select q.id,q.entity_id,q.entity_type,coalesce(v.name,o.name),coalesce(v.city,c.name,o.city_raw),
    coalesce(v.website,o.website),q.details->>'evidence',
    v.id is not null and exists (
      select from public.events e where e.venue_id=v.id and e.start_date between now() and now()+interval '90 days'
        and e.is_public and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
        and e.review_status='approved' and e.status='published' and e.last_verified_at>now()-interval '30 days'
    ), q.details#>>'{research,checked_at}', ct.code::text,ct.name::text,nullif(trim(coalesce(v.address,o.address)), ''),
    exists (
      select from public.events e where
        ((v.id is not null and e.venue_id=v.id) or (o.id is not null and e.organizer_id=o.id))
        and e.start_date between now()-interval '180 days' and now()+interval '90 days'
        and e.is_public and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
        and e.review_status='approved' and e.status='published'
    )
  from public.review_queue q
  left join public.venues v on q.entity_type='venue' and q.entity_id=v.id
    and ((q.status='pending' and v.closed_at is null and v.closure_status in ('open','unknown'))
      or (q.status='resolved' and v.closure_status='temporarily_closed' and q.details->>'monitor_reopening'='true'))
    and v.duplicate_of_id is null
    and v.review_status='approved' and not v.safety_gated and not v.gated_location_private
  left join public.organizations o on q.entity_type='organization' and q.entity_id=o.id
    and ((q.status='pending' and o.status='active') or
      (q.status='resolved' and o.status='archived' and o.dissolved_at is null
       and q.details->>'monitor_reopening'='true' and q.details#>>'{editorial_review,decision}'='retire'
       and o.name=q.details->>'monitored_name' and o.website=q.details#>>'{editorial_review,previous_website}'))
    and o.duplicate_of_id is null and not o.is_defunct
    and not o.safety_gated and not o.gated_location_private and o.claimed_by is null
  left join public.cities c on c.id=o.city_id
  left join public.countries ct on ct.id=coalesce(v.country_id,o.country_id)
  where (q.status='pending' or (q.status='resolved' and (v.closure_status='temporarily_closed' or o.status='archived'))) and q.review_type='directory_closure_check' and q.resolved_by is null
    and coalesce(v.id,o.id) is not null and not coalesce((q.details->>'manual_hold')::boolean,false)
    and (q.details#>>'{research,version}' is distinct from '3'
      or q.details#>>'{research,evidence}' is distinct from q.details->>'evidence'
      or coalesce((q.details#>>'{research,checked_at}')::timestamptz,'-infinity') < now()-
        case when o.status='archived' then interval '30 days'
             when q.details#>>'{research,partial}'='true' then interval '3 days' else interval '30 days' end)
  order by q.details#>>'{research,checked_at}' nulls first, q.created_at,q.id
  limit 3
$$;

revoke all on function public.directory_review_candidates() from public, anon, authenticated;

grant execute on function public.directory_review_candidates() to service_role;
