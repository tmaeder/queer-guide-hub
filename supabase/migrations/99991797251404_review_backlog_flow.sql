-- Stop unchanged blocked work consuming the research budget forever. Escalation
-- previously read a nonexistent admin_review_cases.attempts column and returned {}.
set local lock_timeout = '5s';

create or replace function api_private.review_job_needs_input(p_status text, p_attempts integer, p_outcome jsonb)
returns boolean language sql immutable set search_path = '' as $fn$
 select coalesce(p_status = 'blocked' and (
   p_outcome->>'reason' = any(array[
    'source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
    'conflicting_identity','protected_review','mandatory_human_publication_review',
    'private_consent_or_moderation','visual_evidence_requires_human_review',
    'city_lifecycle_requires_human_review']) or p_attempts >= 3), false)
$fn$;
revoke all on function api_private.review_job_needs_input(text,integer,jsonb) from public, anon;
grant execute on function api_private.review_job_needs_input(text,integer,jsonb) to service_role;

create or replace function api_private.admin_review_escalated_case_ids()
returns uuid[] language sql stable security definer set search_path = '' as $fn$
 select coalesce(array_agg(c.id), '{}'::uuid[])
 from public.admin_review_cases c
 left join public.admin_review_automation_jobs a on a.case_id=c.id
  and a.fingerprint=c.fingerprint and a.policy_version='jev-review-v1'
 left join public.admin_review_research_jobs r on r.case_id=c.id and r.fingerprint=c.fingerprint
 where c.active and (
  api_private.review_job_needs_input(a.status,a.attempts,a.outcome)
  or (a.case_id is null and r.status='blocked' and r.attempts>=3))
$fn$;

do $patch$
declare d text; anchor text := 'and j.next_attempt_at <= now()';
begin
 d := pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure);
 if (length(d)-length(replace(d,anchor,'')))/length(anchor) <> 2 then
  raise exception 'Review claim eligibility changed';
 end if;
 execute replace(d,anchor,anchor||E'\n      and not api_private.review_job_needs_input(j.status,j.attempts,j.outcome)');
end $patch$;

-- Retry the affected backlog once with the new bounded source reader. Every
-- decision still goes through the existing source, confidence and apply gates.
do $recovery$
declare r record; v_after jsonb;
begin
 for r in select j.* from public.admin_review_automation_jobs j
 join public.admin_review_cases c on c.id=j.case_id and c.fingerprint=j.fingerprint and c.active
 where j.status='blocked' and j.outcome->>'reason'='source_unavailable'
  and j.outcome->'source_errors' ? 'Source exceeds 512 KiB limit'
 order by j.updated_at,j.case_id for update of j skip locked
 loop
  update public.admin_review_automation_jobs set status='retry',attempts=0,next_attempt_at=now(),
   lease_token=null,lease_expires_at=null,updated_at=now(),
   outcome=outcome||jsonb_build_object('recovery_upgrade','bounded_source_reader_2mib',
    'previous_attempts',attempts,'requeued_at',now())
   where case_id=r.case_id returning to_jsonb(admin_review_automation_jobs) into v_after;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_automation_job',r.case_id,'source_reader_upgrade_retry',to_jsonb(r),v_after);
 end loop;
end $recovery$;

-- A repaired source or linkage is new evidence and must reset a stopped job.
do $patch$
declare d text; anchor text := 'else null end context from raw';
begin
 d := pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure);
 if (length(d)-length(replace(d,anchor,'')))/length(anchor) <> 1 then
  raise exception 'Review context fingerprint changed';
 end if;
 d := replace(d,anchor,$replacement$
 when public.review_case_family(item)='business_link' then
  case when item->>'entity_table'='organizations' then (
   select jsonb_build_object('website',o.website,'primary_venue_id',o.primary_venue_id,
    'city_id',o.city_id,'country_id',o.country_id,'duplicate_of_id',o.duplicate_of_id)
   from public.organizations o where o.id=(item->>'entity_id')::uuid)
  when item->>'entity_table'='marketplace_brands' then (
   select jsonb_build_object('website',b.website,'organization_id',b.organization_id)
   from public.marketplace_brands b where b.id=(item->>'entity_id')::uuid)
  end
 else null end context from raw
 $replacement$);
 anchor := $a$'catalogue_updated_at',a.catalogue_updated_at)$a$;
 if (length(d)-length(replace(d,anchor,'')))/length(anchor) <> 1 then
  raise exception 'Venue context fingerprint changed';
 end if;
 execute replace(d,anchor,$a$'catalogue_updated_at',a.catalogue_updated_at,'website',e.website,'ticket_url',e.ticket_url)$a$);
end $patch$;

-- Include ticket-only event sources in the explicit URL catalogue. No source is guessed.
do $patch$
declare d text; anchor text := $a$union all select to_jsonb(e->>'source_url') where e->>'source_url' ~ '^https?://'$a$;
begin
 d := pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);
 if (length(d)-length(replace(d,anchor,'')))/length(anchor) <> 1 then
  raise exception 'Review source projection changed';
 end if;
 execute replace(d,anchor,anchor||E'\n'||$a$union all select to_jsonb(e->>'ticket_url') where e->>'ticket_url' ~ '^https?://'$a$);
end $patch$;

-- Summaries and worklists use the same authorization and escalation rules.
do $patch$
declare d text; anchor text := 'return v_result ||';
begin
 d := pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure);
 if (length(d)-length(replace(d,anchor,'')))/length(anchor) <> 1 then
  raise exception 'Review summary contract changed';
 end if;
 execute replace(d,anchor,$replacement$
 return v_result || jsonb_build_object('source_health', (
  with authorized as materialized (
   select w.*, api_private.admin_review_needs_human(w.source_keys,w.item,w.read_risk,w.work_stage,w.id=any(v_escalated)) needs_input
   from public.admin_review_case_worklist w where w.source_keys <@ v_sources
  ), expanded as materialized (
   select w.*, unnest(w.source_keys) source_key from authorized w
  ), counts as (
   select source_key, count(*) cases,
    count(*) filter(where needs_input) needs_you,
    count(*) filter(where work_stage='ready') ready,
    count(*) filter(where work_stage='research') researching,
    count(*) filter(where work_stage='blocked') blocked,
    count(*) filter(where created_at < now()-make_interval(hours=>coalesce((item->>'sla_hours')::integer,168))) overdue,
    min(created_at) oldest_at,
    min(next_attempt_at) filter(where not needs_input and work_stage in ('research','blocked')) next_attempt_at
   from expanded group by source_key
  )
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('label',s.label,'blockers',(
    select coalesce(jsonb_agg(to_jsonb(b)),'[]') from (
     select coalesce(e.outcome->>'reason','unknown') reason,count(*) cases
     from expanded e where e.source_key=c.source_key and e.work_stage='blocked'
     group by 1 order by 2 desc,1 limit 3
    ) b
   )) order by c.needs_you desc,c.overdue desc,c.cases desc,c.source_key),'[]')
  from counts c join public.admin_review_sources s on s.queue_key=c.source_key
 )) ||
 $replacement$);
end $patch$;
