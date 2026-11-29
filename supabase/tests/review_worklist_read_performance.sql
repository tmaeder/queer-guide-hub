-- Compare the pre-optimization query with the optimized RPC on one snapshot.
-- This reference intentionally expands members and hydrates before LIMIT.
-- Run via a database owner connection; all claims and work are rolled back.
begin isolation level repeatable read;
set local statement_timeout='110s';
set local plan_cache_mode=force_custom_plan;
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
 foreach v_role in array array['admin','moderator','editor'] loop
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','user_role',v_role)::text,true);
  for cfg in select * from (values ('ready','priority',1,null::text[],null::text),('ready','age',2,null,null),('ready','confidence',1,null,null),('research','priority',1,null,null),('blocked','priority',1,null,null),('ready','priority',1,array['staging'],null),('ready','priority',1,null,'Cartier'),('ready','priority',1,array['missing-source'],null)) c(scope,sort,page,queues,search) loop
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
