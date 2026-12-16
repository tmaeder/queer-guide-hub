-- Serialize with native case decisions using the same case -> source -> target
-- lock order. Locale reviews must not go stale when another locale is written.
begin;
set local lock_timeout='5s';
set local search_path='';

-- Keep native rows typed. Serializing every case and then decoding every
-- column made grouping exceed the authenticated request budget.
create or replace view api_private.admin_review_grouped_worklist as
with authorized as materialized (
 select c.*,case when c.family='record' then api_private.review_proposal_group_spec(c.item) end spec
 from public.admin_review_case_worklist c
 where c.source_keys <@ (select public.admin_review_authorized_source_keys())
), keyed as (
 select a.*,api_private.admin_review_needs_human(source_keys,item,read_risk,work_stage,read_escalated) needs_human
 from authorized a where spec is not null
), bundles as materialized (
 select spec,count(*)::integer n,
  (array_agg(id order by needs_human desc,created_at,id))[1] representative_id,
  jsonb_agg(item order by created_at,id) grouped_members,
  min(created_at) first_at,max(updated_at) latest_at,min(read_confidence) confidence,
  bool_or(read_risk='safety') safety,bool_or(read_risk='integrity') integrity,
  bool_or(read_escalated) escalated,bool_or(needs_human) needs_human,
  bool_or(required_role='admin') admin_role,bool_or(required_role='moderator') moderator_role
 from keyed group by spec having spec->>'kind'<>'findings' or count(*)>1
)
select a.id,a.case_key,a.family,a.stage,a.required_role,a.item,a.members,a.fingerprint,a.active,a.created_at,a.updated_at,
 a.research_status,a.attempts,a.last_attempt_at,a.next_attempt_at,a.outcome,a.work_stage,a.source_keys,a.member_count,
 a.read_risk,a.read_confidence,a.read_escalated
from authorized a where spec is null or not exists(select 1 from bundles b where b.spec=a.spec)
union all
select md5('review-group:'||(b.spec->>'key'))::uuid id,b.spec->>'key' case_key,'proposal_group' family,
 r.stage,
 case when admin_role then 'admin' when moderator_role then 'moderator' else 'editor' end required_role,
 r.item||jsonb_build_object(
  'entity_table',b.spec->>'table','risk',case when safety then 'safety' when integrity then 'integrity' else 'routine' end,
  'confidence_score',confidence,
  'source_label',case b.spec->>'kind' when 'tags' then 'Tag suggestions' when 'fields' then 'Field corrections'
   when 'translations' then 'Translations' else 'Repeated findings' end,
  'subtitle',n||case b.spec->>'kind' when 'tags' then ' suggested tags' when 'fields' then ' proposed corrections'
   when 'translations' then ' translations · '||(b.spec->>'locale') else ' matching findings' end,
  'meta',coalesce(r.item->'meta','{}')||jsonb_build_object('review_group',b.spec)) item,
 grouped_members members,r.fingerprint,r.active,first_at created_at,latest_at updated_at,
 r.research_status,r.attempts,r.last_attempt_at,r.next_attempt_at,r.outcome,
 case when needs_human then 'ready' else r.work_stage end work_stage,
 array(select distinct m->>'queue_type' from jsonb_array_elements(grouped_members) m) source_keys,n member_count,
 case when safety then 'safety' when integrity then 'integrity' else 'routine' end read_risk,
 confidence read_confidence,escalated read_escalated
from bundles b join authorized r on r.id=b.representative_id;

do $patch$
declare d text;
 case_anchor text:=$a$ target_id:=(spec->>'entity_id')::uuid;$a$;
 fingerprint_anchor text:=$a$ fp:=md5(jsonb_build_array(spec,members,target-'updated_at')::text);$a$;
 worklist_anchor text:='WITH search_candidates AS MATERIALIZED (';
 detail_anchor text:='from api_private.admin_review_grouped_worklist where id=p_group_id';
begin
 -- The same projection with its group predicate pushed before job hydration.
 -- Decisions re-read this snapshot twice; rebuilding every group exceeds the
 -- authenticated statement budget even for a small batch.
 d:=pg_get_viewdef('api_private.admin_review_grouped_worklist'::regclass,true);
 if position('WHERE c.source_keys <@' in d)=0 then raise exception 'Grouped source filter changed';end if;
 d:=replace(d,'WHERE c.source_keys <@',
  $a$WHERE c.family='record' and md5('review-group:'||(api_private.review_proposal_group_spec(c.item)->>'key'))::uuid=p_group_id AND c.source_keys <@$a$);
 execute format($a$create function api_private.review_proposal_group_worklist(p_group_id uuid)
  returns setof public.admin_review_case_worklist language sql stable set search_path='' as %L$a$,d);
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(case_anchor in d)=0 then raise exception 'Grouped decision lock contract changed';end if;
 execute replace(d,case_anchor,case_anchor||$a$
 -- Native case decisions acquire their case before their source/target rows.
 -- Take the same locks first, including machine-eligible siblings in this group.
 perform c.id from public.admin_review_cases c
 where c.active and c.family='record' and exists(
  select 1 from jsonb_array_elements(details->'members') member_row
  where c.item->>'queue_type'=member_row->>'queue_type' and c.item->>'id'=member_row->>'id'
 )
 order by c.id for update of c;
$a$);
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_group_details(uuid)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(fingerprint_anchor in d)=0 or position(detail_anchor in d)=0
 then raise exception 'Grouped review fingerprint contract changed';end if;
 d:=replace(d,detail_anchor,'from api_private.review_proposal_group_worklist(p_group_id) where id=p_group_id');
 execute replace(d,fingerprint_anchor,$a$
 if spec->>'kind'='translations' and jsonb_typeof(target)='object' then
  select jsonb_object_agg(entry.key,case
   when right(entry.key,5)='_i18n' and jsonb_typeof(entry.value)='object'
    then jsonb_build_object(spec->>'locale',entry.value->(spec->>'locale'))
   else entry.value end)
  into target from jsonb_each(target) entry;
 end if;
$a$||fingerprint_anchor);
 -- A virtual group has no primary-key index. Hydrating each page row must reuse
 -- one grouped snapshot instead of rebuilding all groups once per result.
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(worklist_anchor in d)=0 or position('api_private.admin_review_grouped_worklist' in d)=0
 then raise exception 'Grouped worklist contract changed';end if;
 d:=replace(d,'api_private.admin_review_grouped_worklist','grouped_snapshot');
 execute replace(d,worklist_anchor,
  'WITH grouped_snapshot AS MATERIALIZED (SELECT * FROM api_private.admin_review_grouped_worklist), search_candidates AS MATERIALIZED (');
end $patch$;
revoke all on function api_private.review_proposal_group_worklist(uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
