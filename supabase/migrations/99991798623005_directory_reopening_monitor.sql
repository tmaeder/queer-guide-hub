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
    and o.status='active' and o.duplicate_of_id is null and not o.is_defunct
    and not o.safety_gated and not o.gated_location_private and o.claimed_by is null
  left join public.cities c on c.id=o.city_id
  left join public.countries ct on ct.id=coalesce(v.country_id,o.country_id)
  where (q.status='pending' or (q.status='resolved' and v.closure_status='temporarily_closed')) and q.review_type='directory_closure_check' and q.resolved_by is null
    and coalesce(v.id,o.id) is not null and not coalesce((q.details->>'manual_hold')::boolean,false)
    and (q.details#>>'{research,version}' is distinct from '3'
      or q.details#>>'{research,evidence}' is distinct from q.details->>'evidence'
      or coalesce((q.details#>>'{research,checked_at}')::timestamptz,'-infinity') < now()-
        case when q.details#>>'{research,partial}'='true' then interval '3 days' else interval '30 days' end)
  order by q.details#>>'{research,checked_at}' nulls first, q.created_at,q.id
  limit 3
$$;

revoke all on function public.directory_review_candidates() from public, anon, authenticated;

grant execute on function public.directory_review_candidates() to service_role;

create or replace function public.save_directory_research(p_snapshot jsonb,p_research jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare candidate record; clear_flag boolean;
begin
  perform 1 from public.review_queue where id=(p_snapshot->>'review_id')::uuid for update;
  select * into candidate from public.directory_review_candidates() d where to_jsonb(d)=p_snapshot;
  if not found then return false; end if;
  -- Editorial actions may be newer than a search. Never let an incomplete scan
  -- discard a reviewer's explanation or previously reviewed links.
  clear_flag:=not coalesce((p_research->>'partial')::boolean,false) and candidate.recent_events and candidate.evidence ~ '^Website (returned 404|check failed): [^[:space:]]+$'
    and p_research->>'result'='corroborated_activity';
  -- Keep watching opted-in temporary closures. Never republish from source matches.
  if exists(select from public.review_queue where id=candidate.review_id and status='resolved') then
    update public.review_queue set details=details||jsonb_build_object(
      'research',p_research||jsonb_build_object('version',3,'checked_at',now(),'evidence',candidate.evidence),
      'reopening_signal',candidate.recent_events or candidate.recent_activity
        or p_research->>'result'='corroborated_activity')
      where id=candidate.review_id and status='resolved' and details->>'monitor_reopening'='true';
    return found;
  end if;
  update public.review_queue set
    details=details||jsonb_build_object(
      'reviewed_links',coalesce(details->'reviewed_links',jsonb_path_query_array(details,'$.editorial_review.sources[*].url')),
      'research',p_research||jsonb_build_object('version',3,'checked_at',now(),'evidence',candidate.evidence),
      'reason',case when clear_flag then p_research->>'summary'
        else coalesce(details#>>'{editorial_review,summary}',p_research->>'summary') end),
    status=case when clear_flag then 'resolved' else status end,
    resolved_at=case when clear_flag then now() else resolved_at end
  where id=candidate.review_id and status='pending';
  return found;
end $$;

revoke all on function public.save_directory_research(jsonb,jsonb) from public,anon,authenticated;

grant execute on function public.save_directory_research(jsonb,jsonb) to service_role;

update public.admin_automations set description='Check Maps, OpenStreetMap, events, archives, domains and local registers. Recheck monitored temporary closures without paid search.' where slug='directory_review_research';
