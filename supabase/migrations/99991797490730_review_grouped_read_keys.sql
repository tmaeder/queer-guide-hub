-- 99991797490730_review_grouped_read_keys
--
-- TODO: why this migration exists.

begin;
set local lock_timeout = '5s';

-- Each source owns separate rows. A job change never has to lock its case.
create table api_private.review_worklist_case_keys (
 id uuid primary key,
 active boolean not null,
 fingerprint text,
 stage text,
 created_at timestamptz,
 updated_at timestamptz,
 source_keys text[],
 queue_type text,
 source_id uuid,
 member_count integer,
 risk text,
 confidence numeric,
 static_human boolean,
 spec jsonb
);

create table api_private.review_worklist_job_keys (
 case_id uuid not null,
 source text not null,
 fingerprint text,
 stage text,
 escalated boolean,
 primary key (case_id,source)
) partition by list (source);

create table api_private.review_worklist_jev_keys partition of api_private.review_worklist_job_keys for values in ('jev');
create table api_private.review_worklist_research_keys partition of api_private.review_worklist_job_keys for values in ('research');

create index review_worklist_active_case_keys on api_private.review_worklist_case_keys(id) where active;
create index review_worklist_case_group on api_private.review_worklist_case_keys ((md5('review-group:'||(spec->>'key'))::uuid))
 where active and spec is not null;

revoke all on api_private.review_worklist_case_keys, api_private.review_worklist_job_keys,
 api_private.review_worklist_jev_keys, api_private.review_worklist_research_keys
 from public,anon,authenticated,service_role;

create function api_private.review_worklist_case_key(c public.admin_review_cases)
returns api_private.review_worklist_case_keys
language sql stable set search_path = ''
return row(
 c.id,c.active,c.fingerprint,c.stage,c.created_at,c.updated_at,c.source_keys,c.review_queue_type,
 case
  when c.review_queue_type='staging' then c.review_staging_id
  when c.review_queue_type='dedup-review' and c.active then (c.item->>'id')::uuid
 end,
 c.review_member_count,c.review_risk,c.review_confidence,
 c.active and api_private.admin_review_needs_human(c.source_keys,c.item,c.review_risk,'ready',false),
 case when c.active and c.family='record' and c.review_queue_type in (
  'tags','quality-city','quality-venue','quality-village','quality-personality','quality-marketplace',
  'quality-tag','quality-other','ai-suggestions','tag-enrichment','event-quality'
 ) then api_private.review_proposal_group_spec(c.item) end
)::api_private.review_worklist_case_keys;

create function api_private.review_worklist_jev_key(j public.admin_review_automation_jobs)
returns api_private.review_worklist_job_keys
language sql immutable
return row(
 j.case_id,'jev',case when j.policy_version='jev-review-v1' then j.fingerprint end,
 case
  when j.status='blocked' and j.review_block_reason in (
   'visual_evidence_requires_human_review','mandatory_human_publication_review','protected_review'
  ) then 'protected'
  when j.status='blocked' then 'blocked'
  when j.status in ('queued','running','retry') then 'research'
 end,
 api_private.review_job_reason_needs_input(j.status,j.attempts,j.review_block_reason)
)::api_private.review_worklist_job_keys;

create function api_private.review_worklist_research_key(j public.admin_review_research_jobs)
returns api_private.review_worklist_job_keys
language sql immutable
return row(
 j.case_id,'research',j.fingerprint,
 case when j.review_decision_ready then 'ready' when j.status='blocked' then 'blocked' end,
 coalesce(j.status='blocked' and j.attempts>=3,false)
)::api_private.review_worklist_job_keys;

create function api_private.sync_review_worklist_case_key()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare key_row api_private.review_worklist_case_keys;
begin
 if tg_op='TRUNCATE' then
  truncate api_private.review_worklist_case_keys;
  return null;
 elsif tg_op='DELETE' then
  delete from api_private.review_worklist_case_keys where id=old.id;
  return null;
 elsif tg_op='UPDATE' and old.id is distinct from new.id then
  delete from api_private.review_worklist_case_keys where id=old.id;
 end if;

 key_row := api_private.review_worklist_case_key(new);
 insert into api_private.review_worklist_case_keys values (key_row.*)
 on conflict (id) do update set
  (active,fingerprint,stage,created_at,updated_at,source_keys,queue_type,source_id,
   member_count,risk,confidence,static_human,spec)=
  (excluded.active,excluded.fingerprint,excluded.stage,excluded.created_at,excluded.updated_at,
   excluded.source_keys,excluded.queue_type,excluded.source_id,excluded.member_count,
   excluded.risk,excluded.confidence,excluded.static_human,excluded.spec);
 return null;
end
$fn$;

create function api_private.sync_review_worklist_job_key()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare key_row api_private.review_worklist_job_keys;
begin
 if tg_op='TRUNCATE' then
  delete from api_private.review_worklist_job_keys where source=tg_argv[0];
  return null;
 elsif tg_op='DELETE' then
  delete from api_private.review_worklist_job_keys where case_id=old.case_id and source=tg_argv[0];
  return null;
 elsif tg_op='UPDATE' and old.case_id is distinct from new.case_id then
  delete from api_private.review_worklist_job_keys where case_id=old.case_id and source=tg_argv[0];
 end if;

 if tg_argv[0]='jev' then
  key_row := api_private.review_worklist_jev_key(new);
 else
  key_row := api_private.review_worklist_research_key(new);
 end if;

 insert into api_private.review_worklist_job_keys values (key_row.*)
 on conflict (case_id,source) do update
 set (fingerprint,stage,escalated)=(excluded.fingerprint,excluded.stage,excluded.escalated);
 return null;
end
$fn$;

revoke all on function api_private.review_worklist_case_key(public.admin_review_cases),
 api_private.review_worklist_jev_key(public.admin_review_automation_jobs),
 api_private.review_worklist_research_key(public.admin_review_research_jobs),
 api_private.sync_review_worklist_case_key(),api_private.sync_review_worklist_job_key()
 from public,anon,authenticated,service_role;

create trigger sync_review_worklist_case_key
 after insert or update or delete on public.admin_review_cases
 for each row execute function api_private.sync_review_worklist_case_key();
create trigger sync_review_worklist_jev_key
 after insert or update of case_id,fingerprint,policy_version,status,attempts,outcome or delete
 on public.admin_review_automation_jobs for each row execute function api_private.sync_review_worklist_job_key('jev');
create trigger sync_review_worklist_research_key
 after insert or update of case_id,fingerprint,status,attempts,outcome or delete
 on public.admin_review_research_jobs for each row execute function api_private.sync_review_worklist_job_key('research');
create trigger truncate_review_worklist_case_keys after truncate on public.admin_review_cases
 for each statement execute function api_private.sync_review_worklist_case_key();
create trigger truncate_review_worklist_jev_keys after truncate on public.admin_review_automation_jobs
 for each statement execute function api_private.sync_review_worklist_job_key('jev');
create trigger truncate_review_worklist_research_keys after truncate on public.admin_review_research_jobs
 for each statement execute function api_private.sync_review_worklist_job_key('research');

commit;
