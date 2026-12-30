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
  -- Revalidate the exact link alert and evidence at write time. Optional sources may be blocked.
  clear_flag:=coalesce(clear_flag,false) or coalesce((
    candidate.website=p_research#>>'{recovery,website}' and candidate.evidence in
      ('Website returned 404: '||candidate.website,'Website returned 410: '||candidate.website,'Website check failed: '||candidate.website)
    and p_research->>'result' in ('needs_review','corroborated_activity')
    and not exists(select from jsonb_array_elements(p_research->'sources') h where h->>'closed'='true')
    and ((candidate.recent_events and p_research#>>'{recovery,verified_event}'='true') or
      exists(select from jsonb_array_elements(p_research->'context') h
        where h->>'channel' ~ '^social_[0-9]+$' and h->>'url'=p_research#>>'{recovery,post}'
        and h->>'title' ~ '^(youtube|bluesky) · post '))),false);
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
      'resolved_by_research',clear_flag,
      'reason',case when clear_flag then p_research->>'summary'
        else coalesce(details#>>'{editorial_review,summary}',p_research->>'summary') end),
    status=case when clear_flag then 'resolved' else status end,
    resolved_at=case when clear_flag then now() else resolved_at end
  where id=candidate.review_id and status='pending';
  return found;
end $$;

revoke all on function public.save_directory_research(jsonb,jsonb) from public,anon,authenticated;

grant execute on function public.save_directory_research(jsonb,jsonb) to service_role;
