-- A missing-source verdict can arrive after the import check was first seeded.
set lock_timeout = '5s';

create function api_private.queue_blocked_friendly_tags(p_case_id uuid)
returns integer language plpgsql security definer set search_path='' as $fn$
declare changed integer;
begin
 insert into api_private.unmapped_import_tag_checks as checks(suggestion_id,next_check_at)
 select s.id,coalesce(j.updated_at,now())
 from public.admin_review_automation_jobs j
 join public.admin_review_cases c on c.id=j.case_id and c.active and c.fingerprint=j.fingerprint
 join public.tag_suggestions s on s.id=case when pg_input_is_valid(c.item->>'id','uuid') then (c.item->>'id')::uuid end
 where (p_case_id is null or j.case_id=p_case_id)
  and j.status='blocked' and j.review_block_reason='missing_source_url'
  and c.family='record' and c.item->>'queue_type'='tags' and c.case_key='tags:'||s.id
  and c.item->>'risk' in ('routine','integrity')
  and s.status='pending' and s.source='entity-tag-rules-v1'
  and s.reviewed_by is null and s.reviewed_at is null
  and api_private.unsupported_friendly_hint(s.entity_type,s.suggested_tag_name,s.tag_id,s.metadata)
 on conflict(suggestion_id) do update set next_check_at=excluded.next_check_at
 where checks.next_check_at>excluded.next_check_at;
 get diagnostics changed=row_count;
 return changed;
end $fn$;

create function api_private.queue_friendly_tag_after_verdict()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if tg_op='UPDATE' and (old.status,old.review_block_reason,old.fingerprint)
  is not distinct from (new.status,new.review_block_reason,new.fingerprint) then return null; end if;
 perform api_private.queue_blocked_friendly_tags(new.case_id);
 return null;
end $fn$;

revoke all on function api_private.queue_blocked_friendly_tags(uuid),api_private.queue_friendly_tag_after_verdict()
 from public,anon,authenticated,service_role;

create trigger queue_friendly_tag_after_verdict
 after insert or update of status,review_block_reason,fingerprint on public.admin_review_automation_jobs
 for each row when (new.status='blocked' and new.review_block_reason='missing_source_url')
 execute function api_private.queue_friendly_tag_after_verdict();

select api_private.queue_blocked_friendly_tags(null);
reset lock_timeout;
