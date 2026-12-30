-- Read-only equivalence check against production sources; temporary results roll back.
BEGIN;
SET LOCAL statement_timeout='110s';
DO $test$
DECLARE v_union text; v_old_ms numeric; v_new_ms numeric; v_t timestamptz;
BEGIN
 select string_agg(format(
 'select to_jsonb(u)||jsonb_build_object(''source_label'',%L,''risk'',coalesce(u.risk_flags->>''risk'',%L),''public_impact'',%L::boolean,''sla_hours'',%L::integer,''can_reopen'',%L::boolean) item,%L::text min_role from public.%I u where not exists(select 1 from public.admin_review_finding_codes f where f.queue_key=%L and f.subtitle_match=u.subtitle)',
 r.label,r.risk,r.public_impact,r.sla_hours,r.can_reopen,r.min_role,r.view_name,r.queue_key),' union all ' order by r.queue_key)
 into v_union from public.admin_review_sources r where active;

 v_t:=clock_timestamp();
 execute 'create temporary table automation_worklist_before on commit drop as '||format($before$ with raw as (%s), keyed as (
 select item,min_role,public.review_case_key(item) case_key,public.review_case_family(item) family,
 case when public.review_case_family(item)='venue' then (
  select jsonb_build_object('venue_name',e.venue_name,'venue_id',e.venue_id,'city_id',e.city_id,'country_id',e.country_id,
   'catalogue_updated_at',(select max(v.updated_at) from public.venues v where v.city_id=e.city_id)) from public.events e where e.id=(item->>'entity_id')::uuid)
 when public.review_case_family(item)='city_identity' then (
  select jsonb_build_object('qid',c.wikidata_qid,'audit',c.field_provenance->'city_place_audit') from public.cities c where c.id=(item->>'entity_id')::uuid)
 else null end context from raw),
 grouped as (select md5('review-case:'||case_key)::uuid id,case_key,family,
  case when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=3 then 'admin'
       when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=2 then 'moderator' else 'editor' end required_role,
  ((jsonb_agg(item order by (item->>'queue_type'='general-review') desc,item->>'queue_type',item->>'id'))->0)||jsonb_build_object(
    'risk',case when bool_or(item->>'risk'='safety') then 'safety' when bool_or(item->>'risk'='integrity') then 'integrity' else 'routine' end) item,
  jsonb_agg(item order by item->>'queue_type',item->>'id') members,
  md5(jsonb_agg(jsonb_build_object('queue',item->>'queue_type','id',item->>'id','meta',(item->'meta')#-'{details,observed_at}','context',context) order by item->>'queue_type',item->>'id')::text) fingerprint,
  min((item->>'created_at')::timestamptz) created_at,
  max(case when jsonb_typeof(item#>'{meta,details,candidates}')='array' then jsonb_array_length(item#>'{meta,details,candidates}') else 0 end) candidate_count
 from keyed group by case_key,family) select * from grouped$before$,v_union);
 v_old_ms:=extract(epoch from clock_timestamp()-v_t)*1000;
 v_t:=clock_timestamp();
 execute 'create temporary table automation_worklist_after on commit drop as '||format($after$ with raw as materialized (%s), venue_city_activity as materialized (
 select city_id,max(updated_at) catalogue_updated_at from public.venues
 where city_id is not null group by city_id
 ), keyed as (
 select item,min_role,public.review_case_key(item) case_key,public.review_case_family(item) family,
 case when public.review_case_family(item)='venue' then
  case when e.id is not null then jsonb_build_object('venue_name',e.venue_name,'venue_id',e.venue_id,'city_id',e.city_id,'country_id',e.country_id,
   'catalogue_updated_at',a.catalogue_updated_at) end
 when public.review_case_family(item)='city_identity' then (
  select jsonb_build_object('qid',c.wikidata_qid,'audit',c.field_provenance->'city_place_audit') from public.cities c where c.id=(item->>'entity_id')::uuid)
 else null end context from raw
 left join public.events e on public.review_case_family(raw.item)='venue' and e.id=(raw.item->>'entity_id')::uuid
 left join venue_city_activity a on a.city_id=e.city_id),
 grouped as (select md5('review-case:'||case_key)::uuid id,case_key,family,
  case when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=3 then 'admin'
       when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=2 then 'moderator' else 'editor' end required_role,
  ((jsonb_agg(item order by (item->>'queue_type'='general-review') desc,item->>'queue_type',item->>'id'))->0)||jsonb_build_object(
    'risk',case when bool_or(item->>'risk'='safety') then 'safety' when bool_or(item->>'risk'='integrity') then 'integrity' else 'routine' end) item,
  jsonb_agg(item order by item->>'queue_type',item->>'id') members,
  md5(jsonb_agg(jsonb_build_object('queue',item->>'queue_type','id',item->>'id','meta',(item->'meta')#-'{details,observed_at}','context',context) order by item->>'queue_type',item->>'id')::text) fingerprint,
  min((item->>'created_at')::timestamptz) created_at,
  max(case when jsonb_typeof(item#>'{meta,details,candidates}')='array' then jsonb_array_length(item#>'{meta,details,candidates}') else 0 end) candidate_count
 from keyed group by case_key,family) select * from grouped$after$,v_union);
 v_new_ms:=extract(epoch from clock_timestamp()-v_t)*1000;
 if exists((table automation_worklist_before except table automation_worklist_after)
  union all (table automation_worklist_after except table automation_worklist_before)) then
  raise exception 'Worklist cases, fingerprints, or permissions changed';
 end if;
 raise notice 'Equivalent worklist: % cases; before % ms; after % ms',
  (select count(*) from automation_worklist_after),v_old_ms,v_new_ms;
END $test$;
ROLLBACK;
