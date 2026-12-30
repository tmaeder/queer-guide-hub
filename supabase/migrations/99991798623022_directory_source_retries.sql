-- One transaction per small group of completed scans, never overwrite another worker's lease.
create or replace function public.directory_save_social_batch(p_rows jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 if jsonb_array_length(p_rows)>12 then raise exception 'Maximum 12 results per flush';end if;
 update public.directory_social_checks d set checked_at=now(),evidence=r.evidence||jsonb_build_object(
   'linked_directories',coalesce((select jsonb_agg(x.source_slug) from (
     select distinct v.source_slug from public.venue_sources v
     where v.venue_id=s.entity_id and s.kind='venue' and v.source_url is not null
       and v.source_slug in ('spartacus','gayout','prideplaces','queer-connect','outxout','lavenderatlas')
   ) x),'[]'::jsonb)),
   due_at=now()+case when r.evidence->>'newsStatus'='unavailable' and coalesce(d.evidence->>'newsStatus','')<>'unavailable'
     then interval '12 hours'
     when r.evidence->>'newsStatus'='unavailable' then interval '3 days'
     when r.delayed then interval '7 days' else interval '30 days' end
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

-- Keep existing evidence visible while scheduling one retry for prior failed requests.
update public.directory_social_checks set due_at=now()+interval '12 hours'
where checked_at>now()-interval '1 day' and evidence->>'newsStatus'='unavailable' and due_at>now()+interval '12 hours';
