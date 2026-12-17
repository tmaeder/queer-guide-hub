-- Read prepared queue rows and recompute changes from the same transaction snapshot.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

create table api_private.review_grouped_snapshot_rows (
 id uuid primary key,
 group_id uuid,
 representative_id uuid not null,
 spec jsonb,
 member_ids uuid[],
 created_at timestamptz,
 updated_at timestamptz,
 member_count integer,
 read_risk text,
 read_confidence numeric,
 work_stage text,
 source_keys text[],
 read_escalated boolean,
 needs_human boolean,
 queue_type text,
 source_id uuid
);
create index review_grouped_snapshot_groups on api_private.review_grouped_snapshot_rows(group_id)
 where group_id is not null;
create table api_private.review_grouped_snapshot_state (
 singleton boolean primary key default true check (singleton),
 source_keys text[] not null
);
create table api_private.review_grouped_snapshot_changes (
 seq bigint generated always as identity primary key,
 case_id uuid not null,
 group_id uuid
);
revoke all on api_private.review_grouped_snapshot_rows,api_private.review_grouped_snapshot_state,
 api_private.review_grouped_snapshot_changes from public,anon,authenticated,service_role;

create function api_private.mark_review_grouped_snapshot_change()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare
 old_case uuid;
 new_case uuid;
 old_group uuid;
 new_group uuid;
begin
 if tg_op='TRUNCATE' then
  delete from api_private.review_grouped_snapshot_state;
  return null;
 end if;
 if tg_op='UPDATE' and old is not distinct from new then return null; end if;
 if tg_table_name='review_worklist_case_keys' then
  if tg_op<>'INSERT' and old.active then
   old_case:=old.id;
   old_group:=md5('review-group:'||(old.spec->>'key'))::uuid;
  end if;
  if tg_op<>'DELETE' and new.active then
   new_case:=new.id;
   new_group:=md5('review-group:'||(new.spec->>'key'))::uuid;
  end if;
 else
  if tg_op<>'INSERT' then old_case:=old.case_id; end if;
  if tg_op<>'DELETE' then new_case:=new.case_id; end if;
  -- Record the case even when a simultaneous activation is not visible yet.
  insert into api_private.review_grouped_snapshot_changes(case_id,group_id)
  select distinct d.id,md5('review-group:'||(k.spec->>'key'))::uuid
  from (values (old_case),(new_case)) d(id)
  left join api_private.review_worklist_case_keys k on k.id=d.id and k.active
  where d.id is not null;
  return null;
 end if;
 insert into api_private.review_grouped_snapshot_changes(case_id,group_id)
 select distinct d.case_id,d.group_id from (values (old_case,old_group),(new_case,new_group)) d(case_id,group_id)
 where d.case_id is not null;
 return null;
end
$fn$;

create trigger mark_review_grouped_case_change
 after insert or update or delete on api_private.review_worklist_case_keys
 for each row execute function api_private.mark_review_grouped_snapshot_change();
create trigger mark_review_grouped_job_change
 after insert or update or delete on api_private.review_worklist_job_keys
 for each row execute function api_private.mark_review_grouped_snapshot_change();
create trigger invalidate_review_grouped_snapshot
 after truncate on api_private.review_worklist_case_keys
 for each statement execute function api_private.mark_review_grouped_snapshot_change();

-- Reuse the deployed row classifier for both the projector and the live changes.
do $patch$
declare
 routine text:=regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 live_start int:=strpos(routine,'WITH live AS MATERIALIZED');
 scoped_start int:=strpos(routine,'scoped AS MATERIALIZED');
 classifier text;
begin
 if live_start=0 or scoped_start<=live_start then raise exception 'Grouped row classifier changed'; end if;
 classifier:=rtrim(substr(routine,live_start,scoped_start-live_start),E' ,\n');
 classifier:=replace(classifier,$before$   AND (c.queue_type IS DISTINCT FROM 'staging' OR c.source_id IN (SELECT id FROM public.triage_src_staging))
   AND (c.queue_type IS DISTINCT FROM 'dedup-review' OR c.source_id IN (
    SELECT id FROM public.dedup_review_queue WHERE status='open'
   ))$before$,$after$   AND (p_cases IS NULL OR c.id=ANY(p_cases)
    OR (c.spec IS NOT NULL AND md5('review-group:'||(c.spec->>'key'))::uuid=ANY(p_groups)))$after$);
 classifier:=replace(classifier,'SELECT n.id,n.id AS representative_id',
  'SELECT n.id,md5(''review-group:''||(n.spec->>''key''))::uuid AS group_id,n.id AS representative_id');
 classifier:=replace(classifier,'n.work_stage,n.source_keys,n.read_escalated,n.needs_human',
  'n.work_stage,n.source_keys,n.read_escalated,n.needs_human,n.queue_type,n.source_id');
 classifier:=replace(classifier,$before$SELECT md5('review-group:'||(g.spec->>'key'))::uuid,g.representative_id$before$,
  $after$SELECT md5('review-group:'||(g.spec->>'key'))::uuid,md5('review-group:'||(g.spec->>'key'))::uuid,g.representative_id$after$);
 classifier:=replace(classifier,'g.read_risk,stage.work_stage,g.read_escalated)','g.read_risk,stage.work_stage,g.read_escalated),NULL::text,NULL::uuid');
 if strpos(classifier,'c.id=ANY(p_cases)')=0 or strpos(classifier,'AS group_id,n.id AS representative_id')=0 then
  raise exception 'Grouped snapshot columns changed';
 end if;
 execute $create$
  create function api_private.read_review_grouped_snapshot_rows(v_sources text[],p_cases uuid[],p_groups uuid[])
  returns setof api_private.review_grouped_snapshot_rows
  language plpgsql stable set search_path='' set plan_cache_mode='force_custom_plan' as $fn$
  begin
   if cardinality(p_cases)=0 and cardinality(p_groups)=0 then return; end if;
   return query
 $create$||classifier||$create$
   select * from authorized;
  end
  $fn$
 $create$;
 routine:=replace(routine,' v_result jsonb;', $declare$
 v_prepared boolean:=exists(select 1 from api_private.review_grouped_snapshot_state s
  where s.source_keys <@ v_sources and v_sources <@ s.source_keys);
 v_result jsonb;$declare$);
 execute substr(routine,1,strpos(routine,'WITH live AS MATERIALIZED')-1)||$read$
 WITH changed_cases AS MATERIALIZED (
  SELECT DISTINCT d.case_id AS id FROM api_private.review_grouped_snapshot_changes d WHERE v_prepared
 ), changed_groups AS MATERIALIZED (
  SELECT DISTINCT d.group_id AS id FROM api_private.review_grouped_snapshot_changes d
  WHERE v_prepared AND d.group_id IS NOT NULL
  UNION
  SELECT DISTINCT md5('review-group:'||(c.spec->>'key'))::uuid FROM changed_cases d
  JOIN api_private.review_worklist_case_keys c ON c.id=d.id WHERE c.active AND c.spec IS NOT NULL
 ), worklist_rows AS (
  SELECT s.* FROM api_private.review_grouped_snapshot_rows s
  LEFT JOIN changed_cases c ON c.id=s.id
  LEFT JOIN changed_groups g ON g.id=s.group_id
  WHERE v_prepared AND c.id IS NULL AND g.id IS NULL
  UNION ALL
  SELECT * FROM api_private.read_review_grouped_snapshot_rows(v_sources,
   CASE WHEN v_prepared THEN ARRAY(SELECT d.id FROM changed_cases d) END,
   CASE WHEN v_prepared THEN ARRAY(SELECT d.id FROM changed_groups d) END)
 ), authorized AS MATERIALIZED (
  SELECT r.* FROM worklist_rows r
  WHERE (r.queue_type IS DISTINCT FROM 'staging' OR r.source_id IN (SELECT id FROM public.triage_src_staging))
   AND (r.queue_type IS DISTINCT FROM 'dedup-review' OR r.source_id IN (
    SELECT id FROM public.dedup_review_queue WHERE status='open'))
 ),
 $read$||substr(routine,strpos(routine,'scoped AS MATERIALIZED'));
end
$patch$;

create function api_private.refresh_review_grouped_snapshot()
returns void language plpgsql security definer set search_path='' as $fn$
declare
 sources text[];
 full_refresh boolean;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('review_grouped_snapshot',0)) then return; end if;
 select coalesce(array_agg(s.queue_key order by s.queue_key),'{}') into sources
 from public.admin_review_sources s where s.active;
 full_refresh:=not exists(select 1 from api_private.review_grouped_snapshot_state where source_keys=sources)
  or exists(select 1 from api_private.review_grouped_snapshot_changes order by seq offset 1024 limit 1);
 if not full_refresh and not exists(select 1 from api_private.review_grouped_snapshot_changes) then return; end if;

 -- Compute replacements and remove only obsolete rows in the same statement.
 -- Writers that commit later keep their changes in the overlay.
 with changes as (
  delete from api_private.review_grouped_snapshot_changes
  where seq in (select d.seq from api_private.review_grouped_snapshot_changes d order by d.seq
   limit case when full_refresh then null else 1024 end)
  returning case_id,group_id
 ), changed_groups as (
  select group_id from changes where group_id is not null
  union
  select md5('review-group:'||(c.spec->>'key'))::uuid from changes d
  join api_private.review_worklist_case_keys c on c.id=d.case_id where c.active and c.spec is not null
 ), rebuilt as materialized (
  select * from api_private.read_review_grouped_snapshot_rows(sources,
   case when not full_refresh then array(select distinct d.case_id from changes d) end,
   case when not full_refresh then array(select g.group_id from changed_groups g) end)
 ), obsolete as (
  delete from api_private.review_grouped_snapshot_rows s
  where (full_refresh or s.id in (select d.case_id from changes d)
   or s.group_id in (select g.group_id from changed_groups g))
   and not exists(select 1 from rebuilt r where r.id=s.id)
 )
 insert into api_private.review_grouped_snapshot_rows
 select * from rebuilt
 on conflict(id) do update set
  (group_id,representative_id,spec,member_ids,created_at,updated_at,member_count,read_risk,read_confidence,
   work_stage,source_keys,read_escalated,needs_human,queue_type,source_id) =
  (excluded.group_id,excluded.representative_id,excluded.spec,excluded.member_ids,excluded.created_at,
   excluded.updated_at,excluded.member_count,excluded.read_risk,excluded.read_confidence,excluded.work_stage,
   excluded.source_keys,excluded.read_escalated,excluded.needs_human,excluded.queue_type,excluded.source_id);
 if full_refresh then
  insert into api_private.review_grouped_snapshot_state(source_keys) values(sources)
  on conflict(singleton) do update set source_keys=excluded.source_keys;
  analyze api_private.review_grouped_snapshot_rows;
 end if;
end
$fn$;

revoke all on function api_private.mark_review_grouped_snapshot_change(),
 api_private.read_review_grouped_snapshot_rows(text[],uuid[],uuid[]),api_private.refresh_review_grouped_snapshot()
 from public,anon,authenticated,service_role;

insert into public.admin_automations(slug,name,description,managed_by,trigger,action,schedule,enabled,can_run_now,can_dry_run)
values ('review_grouped_snapshot','Prepare grouped review queue','Applies recent changes to prepared review queue rows.',
 'system','{"type":"schedule"}',
 '{"type":"rpc","fn":"api_private.refresh_review_grouped_snapshot","jobname":"review_grouped_snapshot","command":"set statement_timeout=''20s''; select api_private.refresh_review_grouped_snapshot();"}',
 '* * * * *',true,false,false);
select cron.schedule('review_grouped_snapshot','* * * * *',public.admin_automation_effective_command(
 'review_grouped_snapshot','set statement_timeout=''20s''; select api_private.refresh_review_grouped_snapshot();'));
commit;
