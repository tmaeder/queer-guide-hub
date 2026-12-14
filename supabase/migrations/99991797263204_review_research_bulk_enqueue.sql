-- Preserve immediate research enqueueing, with one upsert per statement instead of one per changed case.
set local lock_timeout='5s';
create or replace function api_private.sync_changed_review_research_case()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if tg_op='INSERT' then
  insert into public.admin_review_research_jobs as jobs(case_id,fingerprint)
  select id,fingerprint from review_research_new where active and stage='research'
  on conflict(case_id) do update set fingerprint=excluded.fingerprint,status='queued',attempts=0,
   next_attempt_at=now(),lease_token=null,lease_expires_at=null,outcome='{}',updated_at=now()
  where jobs.fingerprint<>excluded.fingerprint;
 else
  insert into public.admin_review_research_jobs as jobs(case_id,fingerprint)
  select n.id,n.fingerprint from review_research_new n join review_research_old o on o.id=n.id
  where n.active and n.stage='research' and (o.active and o.stage='research' and o.fingerprint=n.fingerprint) is not true
  on conflict(case_id) do update set fingerprint=excluded.fingerprint,status='queued',attempts=0,
   next_attempt_at=now(),lease_token=null,lease_expires_at=null,outcome='{}',updated_at=now()
  where jobs.fingerprint<>excluded.fingerprint;
 end if;
 return null;
end $fn$;
revoke all on function api_private.sync_changed_review_research_case() from public,anon,authenticated;
drop trigger if exists sync_changed_review_research_case on public.admin_review_cases;
create trigger sync_inserted_review_research_cases after insert on public.admin_review_cases
 referencing new table as review_research_new for each statement execute function api_private.sync_changed_review_research_case();
create trigger sync_updated_review_research_cases after update on public.admin_review_cases
 referencing old table as review_research_old new table as review_research_new
 for each statement execute function api_private.sync_changed_review_research_case();
