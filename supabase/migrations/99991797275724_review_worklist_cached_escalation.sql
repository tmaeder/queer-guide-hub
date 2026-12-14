-- Reuse current-job escalation from the authorized snapshot, as the summary does.
set local lock_timeout='5s';
CREATE OR REPLACE FUNCTION api_private.get_admin_review_worklist(p_queue_types text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_scope text DEFAULT 'ready'::text, p_sort text DEFAULT 'priority'::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
 v_summary jsonb := public.get_admin_review_summary();
 v_sources text[] := public.admin_review_authorized_source_keys();

 v_result jsonb;
 v_size integer := greatest(1,least(100,coalesce(p_per_page,50)));
 v_page integer := greatest(1,least(21474836,coalesce(p_page,1)));
BEGIN
 IF p_scope NOT IN ('ready','research','blocked','human') OR p_sort NOT IN ('priority','age','confidence') THEN
  RAISE EXCEPTION 'Invalid case filter';
 END IF;
 WITH search_candidates AS MATERIALIZED (
  SELECT c.id FROM public.admin_review_cases c
  WHERE char_length(btrim(p_search))>=3 AND c.active
   AND api_private.review_member_search_text(c.members) LIKE '%'||replace(replace(replace(lower(btrim(p_search)),E'\\',E'\\\\'),'%',E'\\%'),'_',E'\\_')||'%' ESCAPE E'\\'
   -- The indexed document may match across members; retain exact legacy matching.
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.members) m WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0)
 ), authorized AS MATERIALIZED (
  SELECT c.id,c.work_stage,c.created_at,c.updated_at,
   c.member_count,
   CASE WHEN p_sort='priority' AND c.read_risk='safety' THEN 1 ELSE 0 END AS safety_order,
   CASE WHEN p_sort='confidence' THEN c.read_confidence END AS confidence_order,
   c.source_keys,
   api_private.admin_review_needs_human(c.source_keys,c.item,c.read_risk,c.work_stage,c.read_escalated) AS needs_human
  FROM public.admin_review_case_worklist c WHERE c.source_keys <@ v_sources
 ), filtered AS MATERIALIZED (
  SELECT a.id,a.created_at,a.safety_order,a.confidence_order FROM authorized a
  -- Filter lightweight keys first; only selected cases need their member payload.
  WHERE (CASE WHEN p_scope='human' THEN a.needs_human ELSE a.work_stage=p_scope END)
   AND (p_queue_types IS NULL OR a.source_keys && p_queue_types)
   AND CASE
    WHEN nullif(btrim(p_search),'') IS NULL THEN true
    WHEN char_length(btrim(p_search))>=3 THEN a.id IN (SELECT id FROM search_candidates)
    ELSE EXISTS (
     SELECT 1 FROM public.admin_review_cases source
     WHERE source.id=a.id AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(source.members) m WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0
     )
    )
   END
 ), paged AS MATERIALIZED (
  SELECT * FROM filtered ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id
  LIMIT v_size OFFSET (v_page-1)*v_size
 ), hydrated AS (
  SELECT c.*,p.safety_order,p.confidence_order FROM paged p
  CROSS JOIN LATERAL (
   -- Keep the primary-key lookup correlated with the already limited IDs.
   -- OFFSET 0 prevents flattening it back into a full active-case hash scan.
   SELECT * FROM public.admin_review_case_worklist c WHERE c.id=p.id OFFSET 0
  ) c
 )
 SELECT jsonb_build_object(
  'worklist_available',EXISTS(SELECT 1 FROM public.admin_review_cases),
  'ready_total',(SELECT count(*) FROM authorized WHERE work_stage='ready'),
  'research_total',(SELECT count(*) FROM authorized WHERE work_stage='research'),
  'blocked_total',(SELECT count(*) FROM authorized WHERE work_stage='blocked'),
  'human_total',(SELECT count(*) FROM authorized WHERE needs_human),
  'case_total',(SELECT count(*) FROM authorized),
  'grouped_rows',(SELECT coalesce(sum(member_count),0) FROM authorized),
  'worklist_as_of',(SELECT max(updated_at) FROM authorized),
  'research_enabled',(SELECT enabled FROM public.admin_automations WHERE slug='review_research'),
  'total',(SELECT count(*) FROM filtered),
  'page',v_page,'per_page',v_size,'updated_at',now(),
  'items',coalesce((SELECT jsonb_agg(item||jsonb_build_object(
   'id',CASE WHEN family='record' THEN item->>'id' ELSE id::text END,
   'queue_type',CASE WHEN family='record' THEN item->>'queue_type' ELSE 'review-case' END,
   'can_reopen',family='record' AND coalesce((item->>'can_reopen')::boolean,false),
   'research_recommendation',(SELECT jsonb_build_object('recommendation',r.recommendation,'reason',r.reason,'evidence',r.evidence,'payload',r.payload) FROM public.admin_review_recommendations r WHERE r.queue_type=(CASE WHEN family='record' THEN item->>'queue_type' ELSE 'review-case' END) AND r.item_id=(CASE WHEN family='record' THEN item->>'id' ELSE id::text END)),
   'human_reason',api_private.admin_review_human_reason(source_keys,item,read_risk,work_stage,read_escalated),
   'created_at',created_at,
   'overdue',coalesce((item->>'sla_hours')::int IS NOT NULL AND created_at<now()-make_interval(hours=>(item->>'sla_hours')::int),false),
   'title',CASE WHEN family='artwork' THEN 'Shared artwork · '||jsonb_array_length(members)||' findings' ELSE item->>'title' END,
   'meta',coalesce(item->'meta','{}'::jsonb)||jsonb_build_object(
    'review_case',jsonb_build_object('id',id,'family',family,'stage',work_stage,'fingerprint',fingerprint,
     'member_count',jsonb_array_length(members),'research_status',research_status,'attempts',attempts,
     'last_attempt_at',last_attempt_at,'next_attempt_at',next_attempt_at,'outcome',outcome),
    'original_queue_type',item->>'queue_type','original_item_id',item->>'id')
   ) ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id)
   FROM hydrated),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_summary||v_result;
END $function$;
