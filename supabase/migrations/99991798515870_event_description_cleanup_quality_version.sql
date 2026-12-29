-- Description cleanup is a real event edit, but the writer did not advance
-- updated_at. The recent/current quality scanner therefore reads the same
-- input version forever after cleanup, leaving already-cleared HTML findings.
-- Patch only the existing audited, row-locked writer's actual-change branch;
-- its ownership, ACL, expected snapshot, human/source holds and no-op behavior
-- remain unchanged.
do $migration$
declare
  definition text := pg_get_functiondef('public.apply_event_description_cleanup(jsonb,text)'::regprocedure);
  old_clause constant text := $old$update public.events set description=p->>'description',content_language=coalesce(p->>'language',content_language)$old$;
  new_clause constant text := $new$update public.events set description=p->>'description',content_language=coalesce(p->>'language',content_language),
        updated_at=greatest(clock_timestamp(),e.updated_at+interval '1 microsecond')$new$;
begin
  if (length(definition)-length(replace(definition,old_clause,'')))/length(old_clause) <> 1
     or position(new_clause in definition)>0 then
    raise exception 'Unexpected event description writer; inspect before applying version fix';
  end if;
  execute replace(definition,old_clause,new_clause);
end
$migration$;

-- One-time bounded-by-evidence reconciliation through the normal quality scan.
-- These are public, active, non-gated approved canonicals with an untouched
-- scan-owned HTML finding and a matching immutable cleanup backup AFTER the
-- assessment. This only queues a recheck; it never changes event content,
-- decisions, status, visibility or publication. Do not include hidden/
-- unconfirmed events, manually reviewed findings, or changed source text.
insert into api_private.event_quality_cluster_rescan(event_id)
select distinct e.id
from public.event_quality_issues i
join public.events e on e.id=i.event_id
join public.event_quality_current qc on qc.event_id=e.id
where i.detector='event-quality-scan'
  and i.issue_code='DESCRIPTION_HTML'
  and i.status='open'
  and i.reviewed_by is null
  and i.reviewed_at is null
  and not(coalesce(i.evidence,'{}'::jsonb) ?| array['manual_hold','manual_review_required'])
  and e.is_public is true
  and e.safety_gated is false
  and e.status='active'
  and e.review_status='approved'
  and e.duplicate_of_id is null
  and nullif(btrim(e.description),'') is not null
  and e.description !~* '<[a-z][^>]*>'
  and qc.input_updated_at=e.updated_at
  and exists(
    select 1 from api_private.event_description_backups b
    where b.event_id=e.id
      and b.captured_at>i.last_seen_at
      and b.captured_at>=qc.assessed_at
      and b.source_hash=md5(b.original::text)
      and b.original->>'description' ~* '<[a-z][^>]*>'
      and b.cleaned->>'description'=e.description
      and b.original->>'title'=e.title
      and b.original->'start_date'=to_jsonb(e.start_date)
  )
on conflict(event_id) do nothing;
