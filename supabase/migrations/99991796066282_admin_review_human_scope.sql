-- Admin review: a 'human' scope -- the cases a person must decide -- and a machine-activity summary.
--
-- Measured 2026-11-30: ~17,200 active cases, 0 human decisions in 30 days. Most cases are machine
-- findings with nothing to decide. The review screen now opens on the cases that need a person
-- and nothing else; everything else belongs to the automation arms (run_review_automatic_resolution,
-- dedup crons, review_jev, review_research -- owned by a separate change, untouched here).
--
-- A case is human-visible when it is NOT in automatic research and any of:
--   (a) a kept-human class -- moderation, submissions, brand-ownership, personality-publication,
--       personality dedup (namesake / outing risk), city.safety_notes, accessibility fields;
--   (b) read_risk = 'safety';
--   (c) the machine reports a conflict it cannot resolve (item.meta.review_conflict or
--       item.risk_flags.conflict = true -- forward-compatible keys, none present on 2026-11-30);
--   (d) the machine failed three times: admin_review_cases.attempts >= 3. That column is being added
--       by the parallel automation change and does not exist yet; the check reads the catalog and
--       treats a missing column as zero escalations, so this works before and after it lands. The
--       worklist view's own `attempts` is RESEARCH attempts and is deliberately not used here.
--
-- One predicate, api_private.admin_review_needs_human(), serves both the list and the summary so
-- the count in the header can never disagree with the rows under it.
--
-- Both functions are patched from their live pg_get_functiondef (2026-11-30), not an older file.

create or replace function api_private.admin_review_escalated_case_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare v_ids uuid[] := '{}';
begin
 if exists (
  select 1 from pg_attribute
  where attrelid = 'public.admin_review_cases'::regclass and attname = 'attempts'
   and not attisdropped and attnum > 0
 ) then
  execute 'select coalesce(array_agg(id), ''{}'') from public.admin_review_cases
           where active and coalesce(attempts, 0) >= 3' into v_ids;
 end if;
 return v_ids;
end $fn$;

-- No SET clause on purpose: a SQL function with SET is never inlined, and calling it per row over
-- ~17k cases cost 1.7s against 0.3s inlined (measured 2026-11-30). Both reference only pg_catalog
-- operators, which resolve first regardless of search_path.
--
-- The reason is returned to the UI as `human_reason`, so the screen can say WHY a person is asked
-- without restating this predicate in TypeScript. Order matters only for the label: the kept-human
-- classes are named before the generic 'safety' risk tier.
create or replace function api_private.admin_review_human_reason(
 p_source_keys text[], p_item jsonb, p_read_risk text, p_work_stage text, p_escalated boolean
) returns text
language sql
immutable
as $fn$
 select case
  when coalesce(p_work_stage, '') = 'research' then null
  when 'dedup-review' = any(coalesce(p_source_keys, '{}'))
   and coalesce(p_item->>'content_type', '') in ('personality', 'personalities') then 'personality_duplicate'
  when coalesce(p_item->'risk_flags' ? 'namesake', false) then 'namesake'
  when coalesce(p_item->'meta'->>'field', '') = 'safety_notes' then 'safety_notes'
  when coalesce(p_item->'meta'->>'field', '') like 'accessibility%'
   or coalesce(p_item->'risk_flags' ? 'accessibility', false) then 'accessibility'
  when coalesce(p_source_keys && array['moderation','submissions'], false) then 'moderation'
  when 'brand-ownership' = any(coalesce(p_source_keys, '{}')) then 'brand_ownership'
  when 'personality-publication' = any(coalesce(p_source_keys, '{}')) then 'personality_publication'
  when coalesce(p_item->'meta'->>'review_conflict', '') = 'true'
   or coalesce(p_item->'risk_flags'->>'conflict', '') = 'true' then 'conflict'
  when coalesce(p_escalated, false) then 'machine_failed'
  when coalesce(p_read_risk, '') = 'safety' then 'safety'
 end
$fn$;

create or replace function api_private.admin_review_needs_human(
 p_source_keys text[], p_item jsonb, p_read_risk text, p_work_stage text, p_escalated boolean
) returns boolean
language sql
immutable
as $fn$
 select api_private.admin_review_human_reason(p_source_keys, p_item, p_read_risk, p_work_stage, p_escalated) is not null
$fn$;

revoke all on function api_private.admin_review_escalated_case_ids() from public, anon, authenticated;
revoke all on function api_private.admin_review_needs_human(text[], jsonb, text, text, boolean)
 from public, anon, authenticated;
revoke all on function api_private.admin_review_human_reason(text[], jsonb, text, text, boolean)
 from public, anon, authenticated;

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
 v_escalated uuid[] := api_private.admin_review_escalated_case_ids();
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
   api_private.admin_review_needs_human(c.source_keys,c.item,c.read_risk,c.work_stage,c.id = ANY(v_escalated)) AS needs_human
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
   'human_reason',api_private.admin_review_human_reason(source_keys,item,read_risk,work_stage,id = ANY(v_escalated)),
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

CREATE OR REPLACE FUNCTION api_private.get_admin_review_work_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
 SET enable_nestloop TO 'off'
AS $function$
declare v_result jsonb; v_sources text[]:=public.admin_review_authorized_source_keys();
 v_escalated uuid[] := api_private.admin_review_escalated_case_ids();
begin
 v_result:=public.get_admin_review_summary(); -- Preserves source-level role checks and raw counts.
 return v_result || (select jsonb_build_object(
  'worklist_available',exists(select 1 from public.admin_review_cases),
  'ready_total',count(*) filter(where work_stage='ready'),
  'research_total',count(*) filter(where work_stage='research'),
  'blocked_total',count(*) filter(where work_stage='blocked'),
  'human_total',count(*) filter(where api_private.admin_review_needs_human(source_keys,item,read_risk,work_stage,id = any(v_escalated))),
  'case_total',count(*),'grouped_rows',coalesce(sum(member_count),0),
  'worklist_as_of',max(updated_at),
  'research_enabled',(select enabled from public.admin_automations where slug='review_research'))
 from public.admin_review_case_worklist where source_keys <@ v_sources)
 -- Machine decisions in the last 24 hours: rows a machine closed (no reviewer) plus the
 -- automation ledgers. Admin-only page; these are aggregates and short labels.
 || jsonb_build_object(
  'machine_decided_24h',
   (select count(*) from public.entity_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.dedup_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.admin_review_decisions
     where decided_at > now() - interval '24 hours' and actor_kind = 'automation')
   + (select count(*) from public.admin_review_automation_audit
     where created_at > now() - interval '24 hours')
   + (select count(*) from public.admin_review_repairs
     where created_at > now() - interval '24 hours'),
  'machine_recent', coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || '.' || coalesce(field, ''),
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.entity_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) x), '[]'::jsonb)
   || coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || ' duplicate',
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.dedup_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) y), '[]'::jsonb));
end $function$;

do $verify$
declare v_src text;
begin
 v_src := pg_get_functiondef('api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure);
 if position('''human''' in v_src) = 0 or position('admin_review_needs_human' in v_src) = 0 then
  raise exception 'P1 failed: worklist lacks the human scope';
 end if;
 v_src := pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure);
 if position('admin_review_needs_human' in v_src) = 0 or position('machine_decided_24h' in v_src) = 0 then
  raise exception 'P2 failed: summary lacks human_total / machine_decided_24h';
 end if;
 -- The kept-human classes must stay human whatever the machine does with risk.
 if not api_private.admin_review_needs_human(array['dedup-review'], '{"content_type":"personality"}', 'integrity', 'blocked', false)
  or not api_private.admin_review_needs_human(array['general-review'], '{"meta":{"field":"accessibility_notes"}}', 'integrity', 'ready', false)
  or not api_private.admin_review_needs_human(array['brand-ownership'], '{}', 'integrity', 'ready', false)
  or not api_private.admin_review_needs_human(array['event-quality'], '{}', 'integrity', 'ready', true)
 then
  raise exception 'P3 failed: a kept-human or escalated case is not human-visible';
 end if;
 -- And a routine machine finding must NOT be.
 if api_private.admin_review_needs_human(array['event-quality'], '{"content_type":"events"}', 'integrity', 'ready', false)
  or api_private.admin_review_needs_human(array['brand-ownership'], '{}', 'safety', 'research', false)
 then
  raise exception 'P4 failed: a routine finding or a researching case is human-visible';
 end if;
end $verify$;
