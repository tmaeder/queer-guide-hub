-- Serve the default Review Queue from indexed rows and prepared counts.
begin;
set local lock_timeout = '5s';

alter table api_private.review_grouped_snapshot_state add column landing_totals jsonb;
alter table api_private.review_grouped_snapshot_changes
 alter column case_id drop not null,
 add column source_queue text,
 add column source_id uuid,
 add check (
  (case_id is not null and source_queue is null and source_id is null) or
  (case_id is null and group_id is null and source_queue is not null
   and source_queue in ('staging','dedup-review') and source_id is not null)
 );

create index review_grouped_landing_priority_idx
 on api_private.review_grouped_snapshot_rows
 ((case when read_risk='safety' then 1 else 0 end) desc, created_at, id)
 where needs_human;

create index review_grouped_snapshot_updated_idx
 on api_private.review_grouped_snapshot_rows (updated_at desc nulls last);

create index review_worklist_active_source_id_idx
 on api_private.review_worklist_case_keys (queue_type, source_id)
 where active and queue_type in ('staging','dedup-review');

create function api_private.review_grouped_changed_cases(p_case_id uuid,p_source_queue text,p_source_id uuid)
returns table(case_id uuid) language sql stable set search_path='' as $fn$
 select p_case_id where p_case_id is not null
 union all
 select c.id from api_private.review_worklist_case_keys c
 where p_case_id is null and c.active and c.queue_type in ('staging','dedup-review')
  and c.queue_type=p_source_queue and c.source_id=p_source_id
$fn$;
revoke all on function api_private.review_grouped_changed_cases(uuid,text,uuid)
 from public,anon,authenticated,service_role;

-- Record source transitions in the same transaction as the underlying change.
create function api_private.mark_review_grouped_source_change()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare
 old_id uuid;
 new_id uuid;
begin
 if tg_table_name='ingestion_staging' then
  if tg_op<>'INSERT' and old.review_status='pending_review' and old.disposition='pending' then
   old_id:=old.id;
  end if;
  if tg_op<>'DELETE' and new.review_status='pending_review' and new.disposition='pending' then
   new_id:=new.id;
  end if;
 else
  if tg_op<>'INSERT' and old.status='open' then old_id:=old.id; end if;
  if tg_op<>'DELETE' and new.status='open' then new_id:=new.id; end if;
 end if;

 if old_id is not distinct from new_id then return null; end if;
 -- A case can become active in another transaction before this source commits.
 insert into api_private.review_grouped_snapshot_changes(source_queue,source_id)
 select tg_argv[0],d.id from (values(old_id),(new_id)) d(id) where d.id is not null;
 return null;
end
$fn$;
revoke all on function api_private.mark_review_grouped_source_change()
 from public,anon,authenticated,service_role;

create trigger mark_review_grouped_staging_liveness
 after insert or update of id,review_status,disposition or delete on public.ingestion_staging
 for each row execute function api_private.mark_review_grouped_source_change('staging');
create trigger mark_review_grouped_dedup_liveness
 after insert or update of id,status or delete on public.dedup_review_queue
 for each row execute function api_private.mark_review_grouped_source_change('dedup-review');
create trigger invalidate_review_grouped_staging_liveness
 after truncate on public.ingestion_staging
 for each statement execute function api_private.mark_review_grouped_snapshot_change();
create trigger invalidate_review_grouped_dedup_liveness
 after truncate on public.dedup_review_queue
 for each statement execute function api_private.mark_review_grouped_snapshot_change();

do $patch$
declare
 reader text:=regexp_replace(
  pg_get_functiondef('api_private.read_review_grouped_snapshot_rows(text[],uuid[],uuid[])'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 refresh text:=regexp_replace(pg_get_functiondef('api_private.refresh_review_grouped_snapshot()'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 worklist text:=regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 hydration_start int:=strpos(worklist,'hydrated AS (');
 result_end int:=strpos(worklist,') INTO v_result');
 changes_anchor constant text:='  returning case_id,group_id';
 worklist_cases_anchor constant text:='SELECT DISTINCT d.case_id AS id FROM api_private.review_grouped_snapshot_changes d WHERE v_prepared';
begin
 if strpos(reader,'WHERE c.active AND c.source_keys <@ v_sources')=0
  or strpos(refresh,'where source_keys=sources')=0
  or strpos(refresh,E'  analyze api_private.review_grouped_snapshot_rows;\n end if;')=0
  or strpos(worklist,'WITH changed_cases AS MATERIALIZED')=0
  or strpos(worklist,'v_result jsonb;')=0
  or strpos(worklist,$anchor$'total',(SELECT count(*) FROM filtered)$anchor$)=0
  or strpos(refresh,changes_anchor)=0
  or strpos(refresh,'::uuid from changes d')=0
  or strpos(refresh,'array(select distinct d.case_id from changes d)')=0
  or strpos(refresh,'s.id in (select d.case_id from changes d)')=0
  or strpos(worklist,worklist_cases_anchor)=0
  or hydration_start=0 or result_end<=hydration_start then
  raise exception 'Prepared Review Queue contract changed';
 end if;

 -- Liveness is maintained by the source triggers and checked when rows are projected.
 execute replace(reader,'WHERE c.active AND c.source_keys <@ v_sources',$live$WHERE c.active AND c.source_keys <@ v_sources
   AND (c.queue_type IS DISTINCT FROM 'staging' OR EXISTS (
    SELECT 1 FROM public.triage_src_staging s WHERE s.id=c.source_id
   ))
   AND (c.queue_type IS DISTINCT FROM 'dedup-review' OR EXISTS (
    SELECT 1 FROM public.dedup_review_queue d WHERE d.id=c.source_id AND d.status='open'
   ))$live$);

 refresh:=replace(refresh,'where source_keys=sources','where source_keys=sources AND landing_totals IS NOT NULL');
 refresh:=replace(refresh,changes_anchor,$changes$  returning case_id,group_id,source_queue,source_id
 ), changed_cases as materialized (
  select distinct c.case_id from changes d
  cross join lateral api_private.review_grouped_changed_cases(d.case_id,d.source_queue,d.source_id)c$changes$);
 refresh:=replace(refresh,'::uuid from changes d','::uuid from changed_cases d');
 refresh:=replace(refresh,'array(select distinct d.case_id from changes d)','array(select d.case_id from changed_cases d)');
 refresh:=replace(refresh,'s.id in (select d.case_id from changes d)','s.id in (select d.case_id from changed_cases d)');
 execute replace(refresh,E'  analyze api_private.review_grouped_snapshot_rows;\n end if;',$refresh$
  analyze api_private.review_grouped_snapshot_rows;
 end if;

 -- The counts and prepared rows change in the same refresh transaction.
 update api_private.review_grouped_snapshot_state
 set landing_totals=(
  select jsonb_build_object(
   'ready',count(*) filter (where work_stage='ready'),
   'research',count(*) filter (where work_stage='research'),
   'blocked',count(*) filter (where work_stage='blocked'),
   'human',count(*) filter (where needs_human),
   'cases',count(*),'members',coalesce(sum(member_count),0)
  ) from api_private.review_grouped_snapshot_rows
 );
$refresh$);

 execute $function$
 create function api_private.get_admin_review_grouped_landing(
  v_sources text[], v_totals jsonb, v_page integer, v_size integer
 ) returns jsonb language sql stable set search_path='' set plan_cache_mode='force_generic_plan'
 as $landing$
 WITH changed_cases AS MATERIALIZED (
  SELECT DISTINCT c.case_id AS id FROM api_private.review_grouped_snapshot_changes d
  CROSS JOIN LATERAL api_private.review_grouped_changed_cases(d.case_id,d.source_queue,d.source_id)c
 ), changed_groups AS MATERIALIZED (
  SELECT DISTINCT d.group_id AS id FROM api_private.review_grouped_snapshot_changes d WHERE d.group_id IS NOT NULL
  UNION
  SELECT DISTINCT md5('review-group:'||(c.spec->>'key'))::uuid FROM changed_cases d
  JOIN api_private.review_worklist_case_keys c ON c.id=d.id WHERE c.active AND c.spec IS NOT NULL
 ), excluded AS MATERIALIZED (
  SELECT c.id FROM changed_cases c
  UNION
  SELECT s.id FROM changed_groups g JOIN api_private.review_grouped_snapshot_rows s ON s.group_id=g.id
 ), added AS MATERIALIZED (
  SELECT * FROM api_private.read_review_grouped_snapshot_rows(v_sources,
   ARRAY(SELECT id FROM changed_cases),ARRAY(SELECT id FROM changed_groups))
 ), adjustments AS (
  SELECT work_stage,needs_human,member_count,1 delta FROM added
  UNION ALL
  SELECT s.work_stage,s.needs_human,s.member_count,-1 FROM excluded e
  CROSS JOIN LATERAL (
   SELECT work_stage,needs_human,member_count FROM api_private.review_grouped_snapshot_rows s
   WHERE s.id=e.id OFFSET 0
  ) s
 ), page_candidates AS (
  SELECT base.* FROM (
   SELECT s.*,CASE WHEN s.read_risk='safety' THEN 1 ELSE 0 END safety_order,NULL::numeric confidence_order
   FROM api_private.review_grouped_snapshot_rows s
   WHERE s.needs_human AND NOT (s.id=ANY(ARRAY(SELECT e.id FROM excluded e)))
   ORDER BY safety_order DESC,s.created_at,s.id LIMIT v_size*v_page
  ) base
  UNION ALL
  SELECT a.*,CASE WHEN a.read_risk='safety' THEN 1 ELSE 0 END,NULL::numeric FROM added a WHERE a.needs_human
 ), paged AS MATERIALIZED (
  SELECT * FROM page_candidates ORDER BY safety_order DESC,created_at,id
  LIMIT v_size OFFSET (v_page-1)*v_size
 ),
 $function$||replace(substr(worklist,hydration_start,result_end-hydration_start),
  $total$'total',(SELECT count(*) FROM filtered)$total$,$total$'total',counts.human$total$)||$function$
 ) FROM (
  SELECT (v_totals->>'ready')::bigint+coalesce(sum(delta) FILTER (WHERE work_stage='ready'),0) ready,
         (v_totals->>'research')::bigint+coalesce(sum(delta) FILTER (WHERE work_stage='research'),0) research,
         (v_totals->>'blocked')::bigint+coalesce(sum(delta) FILTER (WHERE work_stage='blocked'),0) blocked,
         (v_totals->>'human')::bigint+coalesce(sum(delta) FILTER (WHERE needs_human),0) human,
         (v_totals->>'cases')::bigint+coalesce(sum(delta),0) cases,
         (v_totals->>'members')::bigint+coalesce(sum(member_count*delta),0) members,
         greatest((SELECT max(updated_at) FROM added),
          (SELECT s.updated_at FROM api_private.review_grouped_snapshot_rows s
           WHERE NOT (s.id=ANY(ARRAY(SELECT e.id FROM excluded e)))
           ORDER BY s.updated_at DESC NULLS LAST LIMIT 1)) as_of
  FROM adjustments
 ) counts;
 $landing$
 $function$;

 worklist:=replace(worklist,' v_result jsonb;',' v_result jsonb; v_landing_totals jsonb;');
 worklist:=replace(worklist,worklist_cases_anchor,$cases$SELECT DISTINCT c.case_id AS id
  FROM api_private.review_grouped_snapshot_changes d
  CROSS JOIN LATERAL api_private.review_grouped_changed_cases(d.case_id,d.source_queue,d.source_id)c
  WHERE v_prepared$cases$);
 execute replace(worklist,' WITH changed_cases AS MATERIALIZED',$dispatch$
 IF v_prepared AND p_scope='human' AND p_sort='priority' AND p_queue_types IS NULL
  AND nullif(btrim(p_search),'') IS NULL THEN
  SELECT landing_totals INTO v_landing_totals FROM api_private.review_grouped_snapshot_state;
  IF v_landing_totals IS NOT NULL THEN
   RETURN v_summary||api_private.get_admin_review_grouped_landing(v_sources,v_landing_totals,v_page,v_size);
  END IF;
 END IF;
 WITH changed_cases AS MATERIALIZED$dispatch$);
end
$patch$;

revoke all on function api_private.get_admin_review_grouped_landing(text[],jsonb,integer,integer)
 from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
