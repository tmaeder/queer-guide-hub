\set ON_ERROR_STOP on
begin;
create schema api_private;
create type public.app_role as enum('admin','moderator','editor');
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('fixture.role',true)=$1::text$$;
create function public.has_any_role_jwt(public.app_role[]) returns boolean language sql stable as $$select current_setting('fixture.role',true)=any($1::text[])$$;
create function public.get_admin_review_summary() returns jsonb language plpgsql stable as $$begin
 if not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]),false)
 then raise insufficient_privilege;end if;return '{"all_total":999,"sources":[]}'::jsonb;end$$;
create table public.admin_review_sources(queue_key text,label text,min_role text,active boolean);
insert into public.admin_review_sources values('a','Admin','admin',true),('m','Moderator','moderator',true),('e','Editor','editor',true),('off','Disabled','editor',false);
create table public.admin_automations(slug text,enabled boolean);
insert into public.admin_automations values('review_research',true);
create table public.admin_review_cases(id uuid primary key,active boolean,fingerprint text,source_keys text[],item jsonb,read_risk text,work_stage text,
 created_at timestamptz default now()-interval '10 days',updated_at timestamptz default now(),next_attempt_at timestamptz default now()+interval '1 hour',
 outcome jsonb default '{}',member_count integer default 1, family text default 'record',members jsonb default '[]',read_confidence numeric default 0.8,research_status text,attempts integer default 1,last_attempt_at timestamptz);
create table public.admin_review_automation_jobs(case_id uuid,fingerprint text,policy_version text,status text,attempts integer,outcome jsonb,
 review_block_reason text generated always as (outcome->>'reason') stored);
create table public.admin_review_research_jobs(case_id uuid,fingerprint text,status text,attempts integer);
create function api_private.review_job_needs_input(p_status text,p_attempts integer,p_outcome jsonb) returns boolean language sql immutable as $$
 select coalesce(p_status='blocked' and(p_outcome->>'reason'=any(array['source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
 'conflicting_identity','protected_review','mandatory_human_publication_review','private_consent_or_moderation','visual_evidence_requires_human_review','city_lifecycle_requires_human_review'])or p_attempts>=3),false)$$;
create function api_private.admin_review_escalated_case_ids() returns uuid[] language sql stable as $$
 select coalesce(array_agg(c.id),'{}'::uuid[]) from public.admin_review_cases c
 left join public.admin_review_automation_jobs a on a.case_id=c.id and a.fingerprint=c.fingerprint and a.policy_version='jev-review-v1'
 left join public.admin_review_research_jobs r on r.case_id=c.id and r.fingerprint=c.fingerprint
 where c.active and (api_private.review_job_needs_input(a.status,a.attempts,a.outcome) or(a.case_id is null and r.status='blocked' and r.attempts>=3))$$;
create function api_private.admin_review_needs_human(text[],jsonb,text,text,boolean) returns boolean language sql immutable as $$select $5 or($3='safety' and $4='ready')$$;
create view public.admin_review_case_worklist as select c.* from public.admin_review_cases c
 left join public.admin_review_automation_jobs a on a.case_id=c.id and a.fingerprint=c.fingerprint and a.policy_version='jev-review-v1'
 left join public.admin_review_research_jobs j on j.case_id=c.id where c.active;
create table public.entity_review_queue(reviewed_at timestamptz,reviewer_id uuid,status text,entity_type text,field text,reviewer_note text);
create table public.dedup_review_queue(like public.entity_review_queue);
create table public.admin_review_decisions(decided_at timestamptz,actor_kind text);
create table public.admin_review_automation_audit(created_at timestamptz);
create table public.admin_review_repairs(created_at timestamptz);
insert into public.entity_review_queue values(now(),null,'approved','event','name','Machine'),(now(),md5('human')::uuid,'approved','event','name','Human');
insert into public.dedup_review_queue values(now(),null,'rejected','venue',null,'Machine'),(now()-interval '2 days',null,'rejected','venue',null,'Old');
insert into public.admin_review_decisions values(now(),'automation');
insert into public.admin_review_automation_audit values(now());
insert into public.admin_review_repairs values(now());
create table public.policy_expected as
 select s.status,n.attempts,o.outcome,api_private.review_job_needs_input(s.status,n.attempts,o.outcome) expected
 from unnest(array['blocked','queued','completed',null])s(status) cross join unnest(array[null,0,2,3,4])n(attempts)
 cross join(select jsonb_build_object('reason',r) outcome from unnest(array['source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
 'conflicting_identity','protected_review','mandatory_human_publication_review','private_consent_or_moderation','visual_evidence_requires_human_review','city_lifecycle_requires_human_review','unknown',null])r
 union all select null::jsonb)o;
\ir ../../migrations/99991797263300_review_summary_shared_snapshot.sql
\ir ../../migrations/99991797263301_review_summary_current_jobs.sql
insert into public.admin_review_cases(id,active,fingerprint,source_keys,item,read_risk,work_stage,created_at,member_count,outcome)
 select md5(n::text)::uuid,true,'current',case n when 1 then array['a'] when 2 then array['m'] when 3 then array['e'] when 4 then array['a','e']
 when 5 then array['unknown'] when 6 then array['e'] when 7 then array['a'] when 8 then array['m'] when 9 then array['e'] else array['off'] end,
 '{"sla_hours":168}',case n when 1 then 'safety' else 'integrity' end,
 case when n in(1,9) then 'ready' when n in(3,5,10) then 'research' else 'blocked' end,
 case n when 3 then now() else now()-interval '10 days' end,case n when 4 then 5 else 1 end,
 case n when 4 then '{"reason":"protected_review"}'::jsonb when 6 then '{"reason":"missing_source"}' else '{}'::jsonb end from generate_series(1,10)n;
insert into public.admin_review_automation_jobs
 select md5(n::text)::uuid,case n when 2 then 'stale' else 'current' end,'jev-review-v1','blocked',case n when 7 then 3 else 2 end,
 case when n in(2,4,6) then '{"reason":"protected_review"}'::jsonb else '{}'::jsonb end from unnest(array[2,4,6,7,8])n;
insert into public.admin_review_research_jobs values(md5('2')::uuid,'current','blocked',3);
do $test$
declare role_name text; result jsonb; allowed text[]; category jsonb; expected jsonb; escalated uuid[];
begin
 assert not exists(select 1 from public.policy_expected e where e.expected is distinct from api_private.review_job_needs_input(e.status,e.attempts,e.outcome)),
  'Escalation truth table changed';
 foreach role_name in array array['admin','moderator','editor'] loop
  perform set_config('fixture.role',role_name,true);
  allowed:=case role_name when 'admin' then array['a','m','e'] when 'moderator' then array['m','e'] else array['e'] end;
  escalated:=api_private.admin_review_escalated_case_ids();
  assert not exists(select 1 from public.admin_review_case_worklist where read_escalated is distinct from (id=any(escalated))), 'Current-job escalation differs from reference';
  result:=api_private.get_admin_review_work_summary();
  assert (result->>'all_total')::integer=999 and (result->>'machine_decided_24h')::integer=5, 'Raw or machine totals changed';
  assert jsonb_array_length(result->'machine_recent')=3, 'Recent machine activity changed';
  assert (result->>'case_total')::integer=case role_name when 'admin' then 8 when 'moderator' then 5 else 3 end, 'Role or mixed-source case leaked';
  assert (result->>'human_total')::integer=case role_name when 'admin' then 5 when 'moderator' then 2 else 1 end, 'Human total or stale fingerprint changed';
  for category in select value from jsonb_array_elements(result->'source_health') loop
   assert category->>'source_key'=any(allowed), 'Unauthorized category leaked';
   select jsonb_build_object('cases',count(*),'needs_you',count(*) filter(where api_private.admin_review_needs_human(source_keys,item,read_risk,work_stage,id=any(escalated))),
    'ready',count(*) filter(where work_stage='ready'),'researching',count(*) filter(where work_stage='research'),'blocked',count(*) filter(where work_stage='blocked'),
    'overdue',count(*) filter(where created_at<now()-make_interval(hours=>coalesce((item->>'sla_hours')::integer,168)))) into expected
   from public.admin_review_case_worklist where source_keys<@allowed and category->>'source_key'=any(source_keys);
   assert category @> expected, 'Category counters differ from authoritative cases';
   select coalesce(jsonb_agg(to_jsonb(b)),'[]') into expected from(
    select coalesce(outcome->>'reason','unknown') reason,count(*) cases from public.admin_review_case_worklist
    where source_keys<@allowed and category->>'source_key'=any(source_keys) and work_stage='blocked'
    group by 1 order by 2 desc,1 limit 3)b;
   assert category->'blockers'=expected, 'Blocker ranking changed';
  end loop;
 end loop;
 perform set_config('fixture.role','guest',true);
 begin perform api_private.get_admin_review_work_summary();raise exception 'Nonstaff accepted';exception when insufficient_privilege then null;end;
 raise notice 'Shared summary: 260 policy comparisons, three staff roles, mixed-source isolation, totals, category counters, blocker ranking, machine activity and nonstaff refusal passed';
end $test$;
create function public.admin_review_authorized_source_keys() returns text[] language sql stable as $$
 select array_agg(queue_key) from public.admin_review_sources where active and (
 public.has_role_jwt('admin') or (min_role='moderator' and public.has_role_jwt('moderator'))
 or(min_role='editor' and public.has_any_role_jwt(array['moderator','editor']::public.app_role[])))$$;
create function api_private.admin_review_human_reason(text[],jsonb,text,text,boolean) returns text language sql immutable as $$select case when $5 then 'machine_failed' end$$;
create function api_private.review_member_search_text(jsonb) returns text language sql immutable as $$
 select lower(string_agg(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle',''),' ')) from jsonb_array_elements($1)m$$;
create table public.admin_review_recommendations(queue_type text,item_id text,recommendation text,reason text,evidence jsonb,payload jsonb);
update public.admin_review_cases set item=item||jsonb_build_object('id',id,'title','Case '||id::text,'queue_type',source_keys[1],'meta','{}'::jsonb);
update public.admin_review_cases set members=jsonb_build_array(item);
\ir ../../migrations/99991797275724_review_worklist_cached_escalation.sql
create or replace function api_private.admin_review_escalated_case_ids() returns uuid[] language plpgsql stable as $$begin raise exception 'Historical job scan used';end$$;
do $pages$
declare role_name text;scope text;allowed text[];expected uuid[];actual uuid[];page integer;result jsonb;
begin
 foreach role_name in array array['admin','moderator','editor'] loop
  perform set_config('fixture.role',role_name,true);
  allowed:=case role_name when 'admin' then array['a','m','e'] when 'moderator' then array['m','e'] else array['e'] end;
  foreach scope in array array['human','ready','research','blocked'] loop
   for page in 1..3 loop
    result:=api_private.get_admin_review_worklist(null,null,scope,'priority',page,2);
    select coalesce(array_agg(id order by safety_order desc,created_at,id),'{}') into expected from (
     select id,created_at,case when read_risk='safety' then 1 else 0 end safety_order from public.admin_review_cases where active and source_keys<@allowed
      and (case when scope='human' then id=any(array[md5('1')::uuid,md5('2')::uuid,md5('4')::uuid,md5('6')::uuid,md5('7')::uuid]) else work_stage=scope end)
     order by safety_order desc,created_at,id limit 2 offset(page-1)*2)x;
    select coalesce(array_agg((value->>'id')::uuid order by ordinality),'{}') into actual from jsonb_array_elements(result->'items') with ordinality;
    assert actual=expected,format('Page mismatch for %s/%s/%s',role_name,scope,page);
    assert (result->>'all_total')::integer=999, 'Raw summary lost';
   end loop;
  end loop;
 end loop;
 perform set_config('fixture.role','admin',true);
 result:=api_private.get_admin_review_worklist(array['e'],null,'human','age',1,50);
 assert jsonb_array_length(result->'items')=2, 'Mixed-source filtering changed';
 result:=api_private.get_admin_review_worklist(null,'Case %','human','priority',1,50);
 assert jsonb_array_length(result->'items')=0, 'Search wildcard treated as a pattern';
 result:=api_private.get_admin_review_worklist(null,md5('6')::uuid::text,'human','priority',1,50);
 assert jsonb_array_length(result->'items')=1, 'Member search changed';
 assert not exists(select 1 from pg_proc where oid='api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure and proconfig @> array['enable_nestloop=off']), 'Planner override retained';
 perform set_config('fixture.role','guest',true);
 begin perform api_private.get_admin_review_worklist(null,null,'human','priority',1,50);raise exception 'Nonstaff page accepted';exception when insufficient_privilege then null;end;
 raise notice 'Worklist: 36 role/scope/page comparisons, mixed-source filters, literal and member search, current-job escalation, planner settings and nonstaff refusal passed';
end $pages$;

create function public.get_admin_review_worklist(text[],text,text,text,integer,integer) returns jsonb
 language sql stable as $$select api_private.get_admin_review_worklist($1,$2,$3,$4,$5,$6)$$;
create function public.get_admin_review_work_summary() returns jsonb
 language sql stable as $$select api_private.get_admin_review_work_summary()$$;
do $roles$
declare role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if not exists(select 1 from pg_roles where rolname=role_name) then execute format('create role %I',role_name);end if;
 end loop;
end $roles$;
create temp table native_pages_before(role_name text,scope text,ordering text,page int,queues text[],search text,result jsonb);
create temp table native_summary_before(role_name text,result jsonb);
do $reference$
declare role_name text;
begin
 foreach role_name in array array['admin','moderator','editor'] loop
  perform set_config('fixture.role',role_name,true);
  insert into native_summary_before values(role_name,public.get_admin_review_work_summary());
  insert into native_pages_before
  select role_name,scope,ordering,page,queues,search,public.get_admin_review_worklist(queues,search,scope,ordering,page,2)
  from unnest(array['human','ready','research','blocked']) s(scope)
  cross join unnest(array['priority','age','confidence']) o(ordering)
  cross join generate_series(1,3) p(page)
  cross join (values (null::text[],null::text),(array['e'],'C'),(null,'Case %'),(null,'Case')) f(queues,search);
 end loop;
end $reference$;
\ir ../../migrations/99991797459685_review_native_snapshot_cost.sql
do $compare$
declare b record;
begin
 for b in select * from native_summary_before loop
  perform set_config('fixture.role',b.role_name,true);
  assert b.result=public.get_admin_review_work_summary(),format('Summary changed for %s',b.role_name);
 end loop;
 for b in select * from native_pages_before loop
  perform set_config('fixture.role',b.role_name,true);
  assert b.result=public.get_admin_review_worklist(b.queues,b.search,b.scope,b.ordering,b.page,2),
   format('Full payload changed for %s/%s/%s/page %s',b.role_name,b.scope,b.ordering,b.page);
 end loop;
 assert not exists(select 1 from public.policy_expected e where e.expected is distinct from
  api_private.review_job_reason_needs_input(e.status,e.attempts,e.outcome->>'reason')), 'Stored reason changed escalation';
 assert not has_function_privilege('authenticated','api_private.review_job_reason_needs_input(text,integer,text)','execute')
  and has_function_privilege('service_role','api_private.review_job_reason_needs_input(text,integer,text)','execute'), 'Private policy grant changed';
 raise notice 'Native snapshot: 432 complete responses, three summaries and 260 stored-reason cases match original';
end $compare$;
rollback;
