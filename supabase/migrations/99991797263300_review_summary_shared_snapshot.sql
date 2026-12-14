-- Share one narrow authorized case snapshot across category and total counts.
set local lock_timeout='5s';
create or replace function api_private.review_job_needs_input(p_status text,p_attempts integer,p_outcome jsonb)
returns boolean language plpgsql immutable set search_path='' as $fn$
begin
 return coalesce(p_status='blocked' and (
  p_outcome->>'reason'=any(array[
   'source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
   'conflicting_identity','protected_review','mandatory_human_publication_review',
   'private_consent_or_moderation','visual_evidence_requires_human_review',
   'city_lifecycle_requires_human_review']) or p_attempts>=3),false);
end $fn$;

CREATE OR REPLACE FUNCTION api_private.get_admin_review_work_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare v_result jsonb; v_sources text[]; v_escalated uuid[];
 v_admin boolean; v_mod boolean; v_ed boolean;
begin
 v_result := public.get_admin_review_summary(); -- Preserves source-level role checks and raw counts.
 -- Same rule as admin_review_authorized_source_keys() (review_case_can_read per
 -- row), with the three role checks evaluated once instead of once per source.
 v_admin := public.has_role_jwt('admin'::public.app_role);
 v_mod := public.has_role_jwt('moderator'::public.app_role);
 v_ed := public.has_any_role_jwt(array['moderator','editor']::public.app_role[]);
 select coalesce(array_agg(queue_key),'{}'::text[]) into v_sources from public.admin_review_sources
  where active and (v_admin or (min_role='moderator' and v_mod) or (min_role='editor' and v_ed));
 v_escalated := api_private.admin_review_escalated_case_ids();
 
 with authorized as materialized (
  select w.source_keys,w.work_stage,w.created_at,w.next_attempt_at,w.outcome->>'reason' block_reason,
   w.member_count,w.updated_at,coalesce((w.item->>'sla_hours')::integer,168) sla_hours,
   api_private.admin_review_needs_human(w.source_keys,w.item,w.read_risk,w.work_stage,w.id=any(v_escalated)) needs_input
  from public.admin_review_case_worklist w where w.source_keys <@ v_sources
 ), expanded as materialized (
  select w.*,unnest(w.source_keys) source_key from authorized w
 ), counts as (
  select source_key,count(*) cases,count(*) filter(where needs_input) needs_you,
   count(*) filter(where work_stage='ready') ready,count(*) filter(where work_stage='research') researching,
   count(*) filter(where work_stage='blocked') blocked,
   count(*) filter(where created_at<now()-make_interval(hours=>sla_hours)) overdue,
   min(created_at) oldest_at,min(next_attempt_at) filter(where not needs_input and work_stage in('research','blocked')) next_attempt_at
  from expanded group by source_key
 ), blocker_counts as (
  select source_key,coalesce(block_reason,'unknown') reason,count(*) cases from expanded where work_stage='blocked' group by 1,2
 )
 select v_result || jsonb_build_object('source_health',(
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('label',s.label,'blockers',(
   select coalesce(jsonb_agg(to_jsonb(b)),'[]') from(
    select reason,cases from blocker_counts bc where bc.source_key=c.source_key order by cases desc,reason limit 3
   )b
  )) order by c.needs_you desc,c.overdue desc,c.cases desc,c.source_key),'[]')
  from counts c join public.admin_review_sources s on s.queue_key=c.source_key
 )) || (select jsonb_build_object(
  'worklist_available',exists(select 1 from public.admin_review_cases),
  'ready_total',count(*) filter(where work_stage='ready'),
  'research_total',count(*) filter(where work_stage='research'),
  'blocked_total',count(*) filter(where work_stage='blocked'),
  'human_total',count(*) filter(where needs_input),
  'case_total',count(*),'grouped_rows',coalesce(sum(member_count),0),'worklist_as_of',max(updated_at),
  'research_enabled',(select enabled from public.admin_automations where slug='review_research')
 ) from authorized) into v_result;
 return v_result
 || jsonb_build_object(
  'machine_decided_24h',
   (select count(*) from public.entity_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.dedup_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.admin_review_decisions
     where decided_at > now() - interval '24 hours' and actor_kind = 'automation')
   + (select count(*) from public.admin_review_automation_audit
     where created_at > now() - interval '24 hours')
   + (select count(*) from public.admin_review_repairs
     where created_at > now() - interval '24 hours'),
  'machine_recent', coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || '.' || coalesce(field, ''),
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.entity_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) x), '[]'::jsonb)
   || coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || ' duplicate',
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.dedup_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) y), '[]'::jsonb));
end $function$
;

