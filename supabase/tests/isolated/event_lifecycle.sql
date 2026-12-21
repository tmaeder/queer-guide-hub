-- Run on a disposable PostgreSQL database from the repository root.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema api_private;
grant usage on schema api_private to service_role;
create table public.events (
  id uuid primary key,title text,start_date timestamptz,end_date timestamptz,
  timezone text,status text,review_status text,duplicate_of_id uuid,updated_at timestamptz,
  seo_indexable boolean default true
);
create table public.event_quality_issues (
  id uuid default gen_random_uuid(),event_id uuid,issue_code text,status text,
  evidence jsonb,detected_at timestamptz,severity text,dimension text
);
create table public.entity_existence_signals (
  entity_type text,entity_id uuid,signal_kind text,verdict text,weight numeric,source text,details jsonb
);
create function public.assert_admin_or_internal() returns void language sql as 'select';
grant select, update on public.events to service_role;

-- Minimal fixture for the live queue definitions patched by the migration.
create table public.admin_review_case_worklist (source_keys text[],family text,item jsonb);
create table public.admin_review_cases (active boolean,family text,item jsonb,fingerprint text);
create table public.admin_review_research_jobs (fingerprint text);
create function api_private.get_admin_review_worklist(
  text[],text,text,text,integer,integer
) returns bigint language plpgsql as $$
declare v_sources text[]:=$1;
begin
  return (select count(*) FROM public.admin_review_case_worklist c WHERE c.source_keys <@ v_sources);
end;
$$;
create function public.claim_admin_review_research_jobs(integer)
returns bigint language sql as $$
  select count(*) from public.admin_review_cases c cross join public.admin_review_research_jobs j
  where c.active and c.fingerprint=j.fingerprint;
$$;
create function public.process_admin_review_local_research(integer)
returns bigint language sql as $$
  select count(*) from public.admin_review_cases c cross join public.admin_review_research_jobs j
  where c.active and c.family='venue' and c.fingerprint=j.fingerprint;
$$;

\ir ../../migrations/99991797875161_event_lifecycle_reports.sql
\ir ../../migrations/99991797884712_bound_event_lifecycle_timezone_lookup.sql

insert into public.events(id,title,start_date,end_date,timezone,status,review_status) values
  ('00000000-0000-0000-0000-000000000001','Expired',now()-interval '3 days',null,'Europe/Zurich','active','approved'),
  ('00000000-0000-0000-0000-000000000002','Rescheduled',now()-interval '2 days',now()-interval '1 day','UTC','active','approved'),
  ('00000000-0000-0000-0000-000000000003','Current',now()-interval '12 hours',null,null,'active','approved'),
  ('00000000-0000-0000-0000-000000000004','Archived',now()-interval '3 days',null,'UTC','active','archived');
insert into public.event_quality_issues(event_id,issue_code,status)
select id,'NAMED_VENUE_UNLINKED','open' from public.events;
insert into public.event_quality_issues(event_id,issue_code,status)
values ('00000000-0000-0000-0000-000000000001','IMAGE_MISSING','open');
insert into public.admin_review_case_worklist
select array['event-quality'],'venue',jsonb_build_object('entity_table','events','entity_id',id) from public.events;
insert into public.admin_review_cases
select true,family,item,'test' from public.admin_review_case_worklist;
insert into public.admin_review_research_jobs values ('test');

do $$
begin
  assert api_private.event_location_expires_at('2026-03-28 18:00+00',null,'Europe/Zurich')
    = '2026-03-29 17:00+00'::timestamptz,'Default expiry must follow the local DST transition';
  assert api_private.event_location_expires_at('2026-03-28 18:00+00',null,'invalid')
    = '2026-03-29 18:00+00'::timestamptz,'Invalid zone must fall back to UTC';
  assert (select count(*) from public.admin_review_src_event_quality where subtitle='NAMED_VENUE_UNLINKED')=1;
  assert (select count(*) from public.admin_review_src_event_quality where subtitle='IMAGE_MISSING')=1;
  assert api_private.get_admin_review_worklist(array['event-quality'],null,null,null,1,20)=1;
  assert public.claim_admin_review_research_jobs(4)=1;
  assert public.process_admin_review_local_research(4)=1;
  assert not has_function_privilege('authenticated','public.apply_event_lifecycle(uuid,boolean)','execute');
  assert not has_table_privilege('anon','public.event_lifecycle_reports','select');
end;
$$;

set local statement_timeout='3s';
do $$
begin
  assert (select count(api_private.event_location_expires_at(t,null,'Europe/Zurich'))
    from generate_series('2026-01-01'::timestamptz,'2026-12-01'::timestamptz,interval '30 minutes') t)>10000;
end;
$$;
reset statement_timeout;

set local role service_role;
do $$
declare
  batch record;
  archived integer;
begin
  select * into strict batch from public.preview_event_lifecycle();
  assert batch.candidates_count=2,'Only expired, active, non-archived rows belong in report';
  assert (select count(*) from public.events where status='completed')=0,'Preview changed events';

  begin
    perform public.apply_event_lifecycle(batch.report_id);
    raise exception 'Applied without explicit flag' using errcode='check_violation';
  exception when raise_exception then null;
  end;

  update public.events set end_date=now()+interval '1 day' where title='Rescheduled';
  archived := public.apply_event_lifecycle(batch.report_id,true);
  assert archived=1,'Apply must skip a rescheduled event';
  assert (select status from public.events where title='Expired')='completed';
  assert (select status from public.events where title='Rescheduled')='active';
  assert public.apply_event_lifecycle(batch.report_id,true)=1,'Report replay must return recorded count';
end;
$$;
rollback;
