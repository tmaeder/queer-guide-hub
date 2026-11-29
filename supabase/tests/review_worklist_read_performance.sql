-- Compare the pre-optimization query with the optimized RPC on one snapshot.
-- This reference intentionally expands members and hydrates before LIMIT.
-- Run via a database owner connection; all claims and work are rolled back.
begin isolation level repeatable read;
set local statement_timeout='110s';
set local plan_cache_mode=force_custom_plan;
-- Synthetic inputs only: index prefilter must preserve literal substring matching.
do $search_literals$
declare members jsonb := jsonb_build_array(
 jsonb_build_object('title',E'A_%\\B','subtitle','MÜNCHEN'),
 jsonb_build_object('title','alpha','subtitle','omega'),
 jsonb_build_object('title','Cartier','subtitle',null));
 cfg record; exact_match boolean; indexed_match boolean; pattern text;
begin
 for cfg in select * from (values
  (E'a_%\\b',true),('münchen',true),('ha om',true),
  (E'_%\\',true),(E'omega\ncartier',false),
  ('not-present',false),('cartier',true),('A_%',true)
 ) cases(term,expected) loop
  select exists(select 1 from jsonb_array_elements(members) m
   where strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(cfg.term))>0)
   into exact_match;
  pattern:='%'||replace(replace(replace(lower(cfg.term),E'\\',E'\\\\'),'%',E'\\%'),'_',E'\\_')||'%';
  indexed_match:=api_private.review_member_search_text(members) like pattern escape E'\\';
  if exact_match is distinct from cfg.expected
   or (indexed_match and exact_match) is distinct from cfg.expected then
   raise exception 'Indexed search literal mismatch: %',cfg.term;
  end if;
 end loop;
end $search_literals$;
do $test$
declare
 v_role text; cfg record; v_before jsonb; v_after jsonb; v_checked integer:=0;
 p_queue_types text[]; p_search text; p_scope text; p_sort text; p_page integer; p_per_page integer:=50;
begin
 if exists(select 1 from public.admin_review_cases where
  review_member_count is distinct from jsonb_array_length(members) or
  review_queue_type is distinct from item->>'queue_type' or
  review_risk is distinct from item->>'risk' or
  review_confidence is distinct from (item->>'confidence_score')::numeric or
  review_staging_id is distinct from case when item->>'queue_type'='staging' then (item->>'id')::uuid end
 ) then raise exception 'Generated read keys differ from case payload'; end if;
 if exists(select 1 from public.admin_review_research_jobs
  where review_decision_ready is distinct from ((outcome->>'decision_ready')='true'))
 or exists(select 1 from public.admin_review_automation_jobs
  where review_block_reason is distinct from outcome->>'reason') then
  raise exception 'Generated research flags differ from evidence payloads';
 end if;
 if exists(
  with expected as materialized (select id,work_stage from (SELECT c.id,
    c.case_key,
    c.family,
    c.stage,
    c.required_role,
    c.item,
    c.members,
    c.fingerprint,
    c.active,
    c.created_at,
    c.updated_at,
    COALESCE(a.status, j.status) AS research_status,
    COALESCE(a.attempts, j.attempts) AS attempts,
    COALESCE(a.updated_at, j.last_attempt_at) AS last_attempt_at,
    COALESCE(a.next_attempt_at, j.next_attempt_at) AS next_attempt_at,
    COALESCE(a.outcome, j.outcome) AS outcome,
        CASE
            WHEN c.stage = 'ready'::text AND a.status = 'blocked'::text AND ((a.outcome ->> 'reason'::text) = ANY (ARRAY['visual_evidence_requires_human_review'::text, 'mandatory_human_publication_review'::text, 'protected_review'::text])) THEN 'ready'::text
            WHEN a.status = 'blocked'::text THEN 'blocked'::text
            WHEN a.status = ANY (ARRAY['queued'::text, 'running'::text, 'retry'::text]) THEN 'research'::text
            WHEN c.stage = 'ready'::text OR j.fingerprint = c.fingerprint AND (j.outcome ->> 'decision_ready'::text) = 'true'::text THEN 'ready'::text
            WHEN j.fingerprint = c.fingerprint AND j.status = 'blocked'::text THEN 'blocked'::text
            ELSE 'research'::text
        END AS work_stage,
    c.source_keys,
    c.review_member_count AS member_count,
    c.review_risk AS read_risk,
    c.review_confidence AS read_confidence
   FROM admin_review_cases c
     LEFT JOIN admin_review_research_jobs j ON j.case_id = c.id
     LEFT JOIN admin_review_automation_jobs a ON a.case_id = c.id AND a.fingerprint = c.fingerprint AND a.policy_version = 'jev-review-v1'::text
  WHERE c.active AND (c.review_queue_type IS DISTINCT FROM 'staging'::text OR (EXISTS ( SELECT 1
           FROM triage_src_staging s
          WHERE s.id = c.review_staging_id)))) original),
  actual as materialized (select id,work_stage from public.admin_review_case_worklist)
  select 1 from (
   (select * from expected except all select * from actual)
   union all
   (select * from actual except all select * from expected)
  ) mismatches
 ) then raise exception 'Live eligibility or stage classification changed'; end if;
 foreach v_role in array array['admin','moderator','editor'] loop
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','user_role',v_role)::text,true);
  for cfg in select * from (values
   ('ready','priority',1,null::text[],null::text),
   ('ready','age',2,null,null),('ready','confidence',1,null,null),
   ('research','priority',1,null,null),('blocked','priority',1,null,null),
   ('ready','priority',1,array['staging'],null),
   ('ready','priority',1,null,'Cartier'),('ready','priority',1,array['missing-source'],null),
   ('ready','priority',1,null,'  cArTiEr  '),('ready','age',2,null,'a'),
   ('ready','confidence',1,null,'the'),('ready','priority',1,null,'qg-no-match-20261129'),
   ('ready','priority',1,null,'%'),('ready','priority',1,null,'_'),
   ('ready','priority',1,null,'München'),('ready','priority',1,null,'Swiss photographer'),
   ('research','priority',1,null,'place'),('blocked','age',2,null,'a')
  ) c(scope,sort,page,queues,search) loop
   p_queue_types:=cfg.queues; p_search:=cfg.search; p_scope:=cfg.scope; p_sort:=cfg.sort; p_page:=cfg.page;
   declare v_summary jsonb:=public.get_admin_review_work_summary(); v_sources text[]:=public.admin_review_authorized_source_keys(); v_items jsonb; v_total bigint;
 v_size integer:=greatest(1,least(100,coalesce(p_per_page,50))); v_page integer:=greatest(1,least(21474836,coalesce(p_page,1)));
begin
 if p_scope not in ('ready','research','blocked') or p_sort not in ('priority','age','confidence') then raise exception 'Invalid case filter'; end if;
 with filtered as materialized (
 select * from public.admin_review_case_worklist c where source_keys <@ v_sources
 and work_stage=p_scope and (p_queue_types is null or exists(select 1 from jsonb_array_elements(c.members) m where m->>'queue_type'=any(p_queue_types)))
 and (nullif(btrim(p_search),'') is null or exists(select 1 from jsonb_array_elements(c.members) m where
   strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0))),
 paged as (select * from filtered order by
  case when p_sort='priority' and item->>'risk'='safety' then 1 else 0 end desc,
  case when p_sort='confidence' then (item->>'confidence_score')::numeric end asc nulls last,
  created_at,id limit v_size offset (v_page-1)*v_size)
 select (select count(*) from filtered),coalesce((select jsonb_agg(item||jsonb_build_object(
  'id',case when family='record' then item->>'id' else id::text end,
  'queue_type',case when family='record' then item->>'queue_type' else 'review-case' end,
  'can_reopen',family='record' and coalesce((item->>'can_reopen')::boolean,false),'created_at',created_at,
  'overdue',coalesce((item->>'sla_hours')::int is not null and created_at<now()-make_interval(hours=>(item->>'sla_hours')::int),false),
  'title',case when family='artwork' then 'Shared artwork · '||jsonb_array_length(members)||' findings' else item->>'title' end,
  'meta',coalesce(item->'meta','{}'::jsonb)||jsonb_build_object('review_case',jsonb_build_object(
   'id',id,'family',family,'stage',work_stage,'fingerprint',fingerprint,'member_count',jsonb_array_length(members),
   'research_status',research_status,'attempts',attempts,'last_attempt_at',last_attempt_at,'next_attempt_at',next_attempt_at,'outcome',outcome),
   'original_queue_type',item->>'queue_type','original_item_id',item->>'id')) order by
   case when p_sort='priority' and item->>'risk'='safety' then 1 else 0 end desc,
   case when p_sort='confidence' then (item->>'confidence_score')::numeric end asc nulls last,created_at,id) from paged),'[]'::jsonb)
 into v_total,v_items;
 v_before := v_summary||jsonb_build_object('items',v_items,'total',v_total,'page',v_page,'per_page',v_size,'updated_at',now());
end;
   v_after:=public.get_admin_review_worklist(p_queue_types,p_search,p_scope,p_sort,p_page,p_per_page);
   if v_before is distinct from v_after then
    raise exception 'Review result changed: role %, scope %, sort %, page %, queues %, search %',v_role,p_scope,p_sort,p_page,p_queue_types,p_search;
   end if;
   v_checked:=v_checked+1;
  end loop;
 end loop;
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 begin
  perform public.get_admin_review_worklist();
  raise exception 'Non-staff caller accessed review queue';
 exception when insufficient_privilege then null;
 end;
 raise notice '% exact result comparisons passed; non-staff rejected',v_checked;
end $test$;
rollback;
