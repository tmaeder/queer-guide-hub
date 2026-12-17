begin;

do $patch$
declare
 projector text:=pg_get_functiondef('api_private.read_review_grouped_snapshot_rows(text[],uuid[],uuid[])'::regprocedure);
 landing text:=pg_get_functiondef('api_private.get_admin_review_grouped_landing(text[],jsonb,integer,integer)'::regprocedure);
 staging_check constant text:=$sql$EXISTS (
    SELECT 1 FROM public.triage_src_staging s WHERE s.id=c.source_id
   )$sql$;
 dedup_check constant text:=$sql$EXISTS (
    SELECT 1 FROM public.dedup_review_queue d WHERE d.id=c.source_id AND d.status='open'
   )$sql$;
 change_lookup constant text:=$sql$SELECT DISTINCT c.case_id AS id FROM api_private.review_grouped_snapshot_changes d
  CROSS JOIN LATERAL api_private.review_grouped_changed_cases(d.case_id,d.source_queue,d.source_id)c$sql$;
 raw_item constant text:='THEN c.item ELSE c.item||';
begin
 if strpos(projector,staging_check)=0 or strpos(projector,dedup_check)=0
  or strpos(landing,change_lookup)=0 or strpos(landing,raw_item)=0 then
  raise exception 'Unexpected grouped review overlay definition';
 end if;

 -- Prevent the planner from hashing an entire live source for a small overlay.
 -- Keep the original scan option when the scheduled refresh rebuilds all rows.
 projector:=replace(projector,staging_check,
  'CASE WHEN p_cases IS NULL THEN '||staging_check||' ELSE '||
  replace(staging_check,'s.id=c.source_id','s.id=c.source_id OFFSET 0')||' END');
 execute replace(projector,dedup_check,
  'CASE WHEN p_cases IS NULL THEN '||dedup_check||' ELSE '||
  replace(dedup_check,$sql$d.status='open'$sql$,$sql$d.status='open' OFFSET 0$sql$)||' END');

 -- Several writes can record the same source transition before the refresh.
 -- Resolve each distinct source once, and union the resulting case IDs.
 landing:=replace(landing,change_lookup,$sql$SELECT d.case_id AS id
  FROM api_private.review_grouped_snapshot_changes d WHERE d.case_id IS NOT NULL
  UNION
  SELECT k.id FROM (
   SELECT DISTINCT source_queue,source_id
   FROM api_private.review_grouped_snapshot_changes WHERE source_id IS NOT NULL
  ) d JOIN api_private.review_worklist_case_keys k
   ON k.active AND k.queue_type=d.source_queue AND k.source_id=d.source_id
   AND k.queue_type IN ('staging','dedup-review')$sql$);

 -- Expand stored JSON once before extracting the item fields in the aggregate.
 execute replace(landing,raw_item,$sql$THEN CASE WHEN jsonb_typeof(c.item)='object' THEN c.item||'{}'::jsonb
    ELSE c.item END ELSE c.item||$sql$);
end
$patch$;

commit;
