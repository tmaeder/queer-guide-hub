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
  update public.review_queue set
    details=details||jsonb_build_object(
      'reviewed_links',coalesce(details->'reviewed_links',jsonb_path_query_array(details,'$.editorial_review.sources[*].url')),
      'research',p_research||jsonb_build_object('version',2,'checked_at',now(),'evidence',candidate.evidence),
      'reason',case when clear_flag then p_research->>'summary'
        else coalesce(details#>>'{editorial_review,summary}',p_research->>'summary') end),
    status=case when clear_flag then 'resolved' else status end,
    resolved_at=case when clear_flag then now() else resolved_at end
  where id=candidate.review_id and status='pending';
  return found;
end $$;

revoke all on function public.save_directory_research(jsonb,jsonb) from public,anon,authenticated;

grant execute on function public.save_directory_research(jsonb,jsonb) to service_role;
