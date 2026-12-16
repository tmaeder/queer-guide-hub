-- 99991797459685_review_native_snapshot_cost
--
-- TODO: why this migration exists.

-- Keep exact queue totals without repeatedly scanning cases or detoasting job outcomes.
DO $migration$
DECLARE
 definition text;
 counts_begin integer;
 counts_end integer;
BEGIN
 PERFORM set_config('lock_timeout','5s',true);

 CREATE FUNCTION api_private.review_job_reason_needs_input(p_status text,p_attempts integer,p_reason text)
 RETURNS boolean LANGUAGE sql IMMUTABLE
 RETURN coalesce(p_status='blocked' AND (
  p_reason=any(array[
   'source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
   'conflicting_identity','protected_review','mandatory_human_publication_review',
   'private_consent_or_moderation','visual_evidence_requires_human_review',
   'city_lifecycle_requires_human_review']) OR p_attempts>=3),false);
 REVOKE ALL ON FUNCTION api_private.review_job_reason_needs_input(text,integer,text) FROM PUBLIC,anon,authenticated;
 GRANT EXECUTE ON FUNCTION api_private.review_job_reason_needs_input(text,integer,text) TO service_role;

 CREATE OR REPLACE FUNCTION api_private.review_job_needs_input(p_status text,p_attempts integer,p_outcome jsonb)
 RETURNS boolean LANGUAGE sql IMMUTABLE
 RETURN api_private.review_job_reason_needs_input(p_status,p_attempts,p_outcome->>'reason');

 definition:=pg_get_viewdef('public.admin_review_case_worklist'::regclass,true);
 IF strpos(definition,'api_private.review_job_needs_input(a.status, a.attempts, a.outcome)')=0 THEN
  RAISE EXCEPTION 'Review worklist escalation contract changed';
 END IF;
 EXECUTE 'CREATE OR REPLACE VIEW public.admin_review_case_worklist AS '||replace(definition,
  'api_private.review_job_needs_input(a.status, a.attempts, a.outcome)',
  'api_private.review_job_reason_needs_input(a.status, a.attempts, a.review_block_reason)');

 definition:=regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '--[^\n]*','','g');
 counts_begin:=strpos(definition,$begin$  'ready_total',(SELECT count(*) FROM authorized WHERE work_stage='ready'),$begin$);
 counts_end:=strpos(definition,$end$  'research_enabled',$end$);
 IF counts_begin=0 OR counts_end<=counts_begin OR strpos(definition,') INTO v_result;')=0 THEN
  RAISE EXCEPTION 'Review worklist totals contract changed';
 END IF;
 definition:=substr(definition,1,counts_begin-1)||$keys$
  'ready_total',counts.ready,
  'research_total',counts.research,
  'blocked_total',counts.blocked,
  'human_total',counts.human,
  'case_total',counts.cases,
  'grouped_rows',counts.members,
  'worklist_as_of',counts.as_of,
$keys$||substr(definition,counts_end);
 EXECUTE replace(definition,') INTO v_result;',$query$) INTO v_result
 FROM (
  SELECT count(*) FILTER (WHERE work_stage='ready') ready,
         count(*) FILTER (WHERE work_stage='research') research,
         count(*) FILTER (WHERE work_stage='blocked') blocked,
         count(*) FILTER (WHERE needs_human) human,
         count(*) cases, coalesce(sum(member_count),0) members, max(updated_at) as_of
  FROM authorized
 ) counts;$query$);

 -- Bound fallback reads separately from the shorter grouped-worklist budget.
 ALTER FUNCTION public.get_admin_review_worklist(text[],text,text,text,integer,integer)
  SET statement_timeout='12s';
 ALTER FUNCTION public.get_admin_review_work_summary() SET statement_timeout='12s';
 NOTIFY pgrst,'reload schema';
END $migration$;
