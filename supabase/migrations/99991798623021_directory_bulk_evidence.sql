-- One transaction per small group of completed scans, never overwrite another worker's lease.
create function public.directory_save_social_batch(p_rows jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if jsonb_array_length(p_rows)>12 then raise exception 'Maximum 12 results per flush';end if;
 update public.directory_social_checks d set checked_at=now(),evidence=r.evidence,
   due_at=now()+case when r.delayed then interval '7 days' else interval '30 days' end
 from jsonb_to_recordset(p_rows) r(kind text,entity_id uuid,lease timestamptz,evidence jsonb,delayed boolean)
 join api_private.directory_social_scope s using(kind,entity_id)
 where d.kind=r.kind and d.entity_id=r.entity_id and d.due_at=r.lease and r.lease>now()
 and jsonb_typeof(r.evidence)='object' and r.evidence ? 'checked_url'
 and (r.evidence->>'checked_url') is not distinct from s.website;
 get diagnostics saved=row_count;
 return saved;
end $$;

revoke all on function public.directory_save_social_batch(jsonb) from public,anon,authenticated;

grant execute on function public.directory_save_social_batch(jsonb) to service_role;

-- Resolve the association's own public pin only. Do not search unrelated namesakes.
create function public.directory_review_sources(p_review uuid)
returns table(slug text,url text)
language sql stable security invoker set search_path='' as $$
 select distinct v.source_slug::text,v.source_url::text
 from public.review_queue q
 join api_private.directory_social_scope s on (s.kind,s.entity_id)=(q.entity_type,q.entity_id)
 left join public.organizations o on s.kind='organization' and o.id=s.entity_id and o.claimed_by is null
 join public.venues pin on pin.id=case when s.kind='venue' then s.entity_id else o.primary_venue_id end
   and (s.kind='venue' or pin.organization_id=o.id)
   and pin.review_status='approved' and not pin.safety_gated and not pin.gated_location_private
   and pin.closed_at is null and pin.duplicate_of_id is null
 join public.venue_sources v on v.venue_id=pin.id
 where q.id=p_review and q.review_type='directory_closure_check' and q.status='pending' and q.resolved_by is null
   and not coalesce((q.details->>'manual_hold')::boolean,false)
   and v.source_slug in ('spartacus','gayout','prideplaces','queer-connect','outxout','lavenderatlas')
   and v.source_url like 'https://%' and length(v.source_url)<500
 order by 1,2 limit 5
$$;

revoke all on function public.directory_review_sources(uuid) from public,anon,authenticated;

grant execute on function public.directory_review_sources(uuid) to service_role;
