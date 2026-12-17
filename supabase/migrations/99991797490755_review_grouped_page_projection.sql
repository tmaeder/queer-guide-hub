-- 99991797490755_review_grouped_page_projection
--
-- TODO: why this migration exists.

begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

-- The triggers are already active. Key locks fence concurrent deletes. If a
-- writer projects a newer row, ON CONFLICT keeps the writer's version.
insert into api_private.review_worklist_case_keys
select k.* from public.admin_review_cases c
cross join lateral api_private.review_worklist_case_key(c) k
where c.active for key share of c
on conflict (id) do nothing;

insert into api_private.review_worklist_job_keys
select k.* from public.admin_review_automation_jobs j
cross join lateral api_private.review_worklist_jev_key(j) k for key share of j
on conflict (case_id,source) do nothing;

insert into api_private.review_worklist_job_keys
select k.* from public.admin_review_research_jobs j
cross join lateral api_private.review_worklist_research_key(j) k for key share of j
on conflict (case_id,source) do nothing;

analyze api_private.review_worklist_case_keys;
analyze api_private.review_worklist_jev_keys;
analyze api_private.review_worklist_research_keys;

do $patch$
declare
 routine text;
 titles text;
 first_cte integer;
 title_start integer;
 title_end integer;
 result_start integer;
 count_start integer;
 count_end integer;
begin
 routine:=regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '--[^\n]*','','g');
 first_cte:=strpos(routine,'WITH grouped_snapshot AS MATERIALIZED');
 title_start:=strpos(routine,'target_titles AS MATERIALIZED');
 title_end:=strpos(routine,'search_candidates AS MATERIALIZED');
 result_start:=strpos(routine,$result$SELECT jsonb_build_object(
  'worklist_available'$result$);
 count_start:=strpos(routine,$count$  'ready_total',(SELECT count(*) FROM authorized WHERE work_stage='ready'),$count$);
 count_end:=strpos(routine,$count$  'research_enabled',$count$);
 if first_cte=0 or title_start<=first_cte or title_end<=title_start or result_start<=title_end
  or count_start<=result_start or count_end<=count_start then
  raise exception 'Grouped worklist projection contract changed';
 end if;
 titles:=substr(routine,title_start,title_end-title_start);
 routine:=substr(routine,1,first_cte-1)||$read$WITH live AS MATERIALIZED (
  SELECT c.*,
   CASE
    WHEN c.stage='ready' AND a.stage='protected' THEN 'ready'
    WHEN a.stage IN ('blocked','protected') THEN 'blocked'
    WHEN a.stage='research' THEN 'research'
    WHEN c.stage='ready' OR j.stage='ready' THEN 'ready'
    WHEN j.stage='blocked' THEN 'blocked'
    ELSE 'research'
   END work_stage,
   coalesce(a.escalated, a.case_id IS NULL AND j.escalated, false) read_escalated
  FROM api_private.review_worklist_case_keys c
  LEFT JOIN api_private.review_worklist_jev_keys a ON a.case_id=c.id AND a.fingerprint=c.fingerprint
  LEFT JOIN api_private.review_worklist_research_keys j ON j.case_id=c.id AND j.fingerprint=c.fingerprint
  WHERE c.active AND c.source_keys <@ v_sources
   AND (c.queue_type IS DISTINCT FROM 'staging' OR c.source_id IN (SELECT id FROM public.triage_src_staging))
   AND (c.queue_type IS DISTINCT FROM 'dedup-review' OR c.source_id IN (
    SELECT id FROM public.dedup_review_queue WHERE status='open'
   ))
 ), native AS MATERIALIZED (
  SELECT l.*,l.work_stage<>'research' AND (l.static_human OR l.read_escalated) needs_human
  FROM live l
 ), groups AS MATERIALIZED (
  SELECT spec, count(*)::int member_count,
   (array_agg(id ORDER BY needs_human DESC,created_at,id))[1] representative_id,
   array_agg(id) member_ids,
   min(created_at) created_at,max(updated_at) updated_at,min(confidence) read_confidence,
   CASE WHEN bool_or(risk='safety') THEN 'safety'
        WHEN bool_or(risk='integrity') THEN 'integrity' ELSE 'routine' END read_risk,
   bool_or(read_escalated) read_escalated,
   bool_or(needs_human) any_human,array_agg(DISTINCT queue_type) source_keys
  FROM native WHERE spec IS NOT NULL
  GROUP BY spec HAVING spec->>'kind'<>'findings' OR count(*)>1
 ), authorized AS MATERIALIZED (
  SELECT n.id,n.id AS representative_id,NULL::jsonb spec,NULL::uuid[] member_ids,
   n.created_at,n.updated_at,n.member_count,n.risk AS read_risk,n.confidence AS read_confidence,
   n.work_stage,n.source_keys,n.read_escalated,n.needs_human
  FROM native n
  WHERE n.spec IS NULL OR NOT EXISTS (SELECT 1 FROM groups g WHERE g.spec=n.spec)
  UNION ALL
  SELECT md5('review-group:'||(g.spec->>'key'))::uuid,g.representative_id,g.spec,g.member_ids,
   g.created_at,g.updated_at,g.member_count,g.read_risk,g.read_confidence,
   stage.work_stage,g.source_keys,g.read_escalated,
   api_private.admin_review_needs_human(g.source_keys,item.item,g.read_risk,stage.work_stage,g.read_escalated)
  FROM groups g
  JOIN native representative ON representative.id=g.representative_id
  CROSS JOIN LATERAL (
   SELECT c.item FROM public.admin_review_cases c WHERE c.id=g.representative_id OFFSET 0
  ) item
  CROSS JOIN LATERAL (
   SELECT CASE WHEN g.any_human THEN 'ready' ELSE representative.work_stage END work_stage
  ) stage
  WHERE g.source_keys <@ v_sources
 ), scoped AS MATERIALIZED (
  SELECT a.*,
   CASE WHEN p_sort='priority' AND a.read_risk='safety' THEN 1 ELSE 0 END safety_order,
   CASE WHEN p_sort='confidence' THEN a.read_confidence END confidence_order
  FROM authorized a
  WHERE CASE WHEN p_scope='human' THEN a.needs_human ELSE a.work_stage=p_scope END
   AND (p_queue_types IS NULL OR a.source_keys && p_queue_types)
 ), search_targets AS MATERIALIZED (
  SELECT id,spec->>'table' table_key,(spec->>'entity_id')::uuid entity_id
  FROM scoped WHERE nullif(btrim(p_search),'') IS NOT NULL AND spec IS NOT NULL
 ), $read$||titles||$read$filtered AS MATERIALIZED (
  SELECT a.* FROM scoped a
  WHERE nullif(btrim(p_search),'') IS NULL OR EXISTS (
   SELECT 1 FROM public.admin_review_cases c LEFT JOIN target_titles t ON t.id=a.id
   WHERE c.id=a.representative_id
    AND (
     strpos(lower(coalesce(t.title,c.item->>'title','')),lower(btrim(p_search)))>0
     OR CASE WHEN a.spec IS NULL THEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(c.members) m
      WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0
     ) ELSE EXISTS (
      SELECT 1 FROM public.admin_review_cases m WHERE m.id=ANY(a.member_ids)
       AND strpos(lower(coalesce(m.item->>'title','')||' '||coalesce(m.item->>'subtitle','')),lower(btrim(p_search)))>0
     ) END
    )
  )
 ), paged AS MATERIALIZED (
  SELECT * FROM filtered
  ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id
  LIMIT v_size OFFSET (v_page-1)*v_size
 ), hydrated AS (
  SELECT p.id,CASE WHEN p.spec IS NULL THEN c.family ELSE 'proposal_group' END family,
   CASE WHEN p.spec IS NULL THEN c.item ELSE c.item||jsonb_build_object(
    'entity_table',p.spec->>'table','risk',p.read_risk,'confidence_score',p.read_confidence,
    'source_label',CASE p.spec->>'kind' WHEN 'tags' THEN 'Tag suggestions' WHEN 'fields' THEN 'Field corrections'
     WHEN 'translations' THEN 'Translations' ELSE 'Repeated findings' END,
    'subtitle',p.member_count||CASE p.spec->>'kind' WHEN 'tags' THEN ' suggested tags'
     WHEN 'fields' THEN ' proposed corrections' WHEN 'translations' THEN ' translations · '||(p.spec->>'locale')
     ELSE ' matching findings' END,
    'meta',coalesce(c.item->'meta','{}'::jsonb)||jsonb_build_object('review_group',p.spec)
   ) END item,
   CASE WHEN p.spec IS NULL THEN jsonb_array_length(c.members) ELSE p.member_count END member_count,
   p.created_at,p.work_stage,p.source_keys,p.read_risk,p.read_escalated,p.safety_order,p.confidence_order,
   c.fingerprint,c.research_status,c.attempts,c.last_attempt_at,c.next_attempt_at,c.outcome
  FROM paged p
  CROSS JOIN LATERAL (
   SELECT * FROM public.admin_review_case_worklist c WHERE c.id=p.representative_id OFFSET 0
  ) c
 )
 $read$||substr(routine,result_start,count_start-result_start)||$counts$
  'ready_total',counts.ready,'research_total',counts.research,'blocked_total',counts.blocked,
  'human_total',counts.human,'case_total',counts.cases,'grouped_rows',counts.members,
  'worklist_as_of',counts.as_of,
$counts$||substr(routine,count_end);
 routine:=replace(routine,'jsonb_array_length(members)','member_count');
 routine:=replace(routine,') INTO v_result;',$aggregate$) INTO v_result
 FROM (
  SELECT count(*) FILTER (WHERE work_stage='ready') ready,
         count(*) FILTER (WHERE work_stage='research') research,
         count(*) FILTER (WHERE work_stage='blocked') blocked,
         count(*) FILTER (WHERE needs_human) human,
         count(*) cases,coalesce(sum(member_count),0) members,max(updated_at) as_of
  FROM authorized
 ) counts;$aggregate$);
 execute routine;
end
$patch$;

do $detail$
declare
 routine text;
 anchor text:=$a$md5('review-group:'||(api_private.review_proposal_group_spec(c.item)->>'key'))::uuid=p_group_id$a$;
begin
 routine:=regexp_replace(pg_get_functiondef('api_private.review_proposal_group_worklist(uuid)'::regprocedure),'--[^\n]*','','g');
 if strpos(routine,anchor)=0 then raise exception 'Grouped detail lookup contract changed';end if;
 execute replace(routine,anchor,$lookup$c.id IN (
  SELECT k.id FROM api_private.review_worklist_case_keys k
  WHERE k.active AND k.spec IS NOT NULL AND md5('review-group:'||(k.spec->>'key'))::uuid=p_group_id
 )$lookup$);
end
$detail$;

alter function public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)
 set statement_timeout='5s';
notify pgrst,'reload schema';
commit;
