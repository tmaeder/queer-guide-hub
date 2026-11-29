SET LOCAL lock_timeout = '15s';
DO $patch$
DECLARE
 definition text := pg_get_viewdef('public.admin_review_case_worklist'::regclass,true);
 anchor text := 'c.source_keys';
 queue_anchor text := $anchor$(c.item ->> 'queue_type'::text)$anchor$;
BEGIN
 IF strpos(definition,anchor)=0 OR strpos(definition,queue_anchor)=0 THEN
  RAISE EXCEPTION 'Review worklist read contract changed';
 END IF;
 definition:=replace(definition,anchor,anchor||', c.review_member_count AS member_count, c.review_risk AS read_risk, c.review_confidence AS read_confidence');
 definition:=replace(definition,queue_anchor,'c.review_queue_type');
 -- pg_get_viewdef can add an extra parenthesis around the cast; replacing
 -- the inner expression preserves either rendering.
 definition:=replace(definition,$anchor$(c.item ->> 'id'::text)::uuid$anchor$,'c.review_staging_id');
 IF strpos(definition,$anchor$c.item ->> 'id'$anchor$)>0 THEN RAISE EXCEPTION 'Staging identity predicate not replaced'; END IF;
 EXECUTE 'CREATE OR REPLACE VIEW public.admin_review_case_worklist WITH(security_invoker=true) AS '||definition;

 definition:=pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure);
 IF strpos(definition,'jsonb_array_length(members)')=0 THEN RAISE EXCEPTION 'Summary count contract changed'; END IF;
 EXECUTE replace(definition,'jsonb_array_length(members)','member_count');

 definition:=pg_get_functiondef('api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure);
 IF strpos(definition,'jsonb_array_length(c.members) AS member_count')=0 THEN RAISE EXCEPTION 'Worklist count contract changed'; END IF;
 definition:=replace(definition,'jsonb_array_length(c.members) AS member_count','c.member_count');
 definition:=replace(definition,$anchor$c.item->>'risk'$anchor$,'c.read_risk');
 definition:=replace(definition,$anchor$(c.item->>'confidence_score')::numeric$anchor$,'c.read_confidence');
 EXECUTE definition;
END $patch$;
