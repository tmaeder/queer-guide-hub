-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261129132055 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- One maintenance policy for the active-case covering index. Its visibility
-- map was lost in the earlier stored-column rewrite, and the default 20%
-- dead-row trigger let it remain stale long after that migration completed.
SET LOCAL lock_timeout='15s';
ALTER TABLE public.admin_review_cases SET (
 autovacuum_vacuum_scale_factor=0.01,
 autovacuum_vacuum_threshold=100,
 autovacuum_analyze_scale_factor=0.01,
 autovacuum_analyze_threshold=100
);
-- Preserve role checks, live staging eligibility and exact response contents.
CREATE OR REPLACE FUNCTION api_private.get_admin_review_worklist(p_queue_types text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_scope text DEFAULT 'ready'::text, p_sort text DEFAULT 'priority'::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
 SET enable_nestloop TO 'off'
AS $function$
DECLARE
 v_summary jsonb := public.get_admin_review_summary();
 v_sources text[] := public.admin_review_authorized_source_keys();
 v_result jsonb;
 v_size integer := greatest(1,least(100,coalesce(p_per_page,50)));
 v_page integer := greatest(1,least(21474836,coalesce(p_page,1)));
BEGIN
 IF p_scope NOT IN ('ready','research','blocked') OR p_sort NOT IN ('priority','age','confidence') THEN
  RAISE EXCEPTION 'Invalid case filter';
 END IF;
 WITH authorized AS MATERIALIZED (
  SELECT c.id,c.work_stage,c.created_at,c.updated_at,
   c.member_count,
   CASE WHEN p_sort='priority' AND c.read_risk='safety' THEN 1 ELSE 0 END AS safety_order,
   CASE WHEN p_sort='confidence' THEN c.read_confidence END AS confidence_order,
   (p_queue_types IS NULL OR c.source_keys && p_queue_types) AND
   (nullif(btrim(p_search),'') IS NULL OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(c.members) m
    WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0
   )) AS matches
  FROM public.admin_review_case_worklist c WHERE c.source_keys <@ v_sources
 ), filtered AS MATERIALIZED (
  SELECT id,created_at,safety_order,confidence_order FROM authorized
  WHERE work_stage=p_scope AND matches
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
END $function$
;
