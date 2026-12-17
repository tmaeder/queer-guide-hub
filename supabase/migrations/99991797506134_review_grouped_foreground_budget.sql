-- Reuse the compact case keys when group classification has the same inputs.
begin;
set local lock_timeout = '5s';

do $patch$
declare
 definition text := regexp_replace(
  pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '--[^\n]*', '', 'g'
 );
 old_classification constant text := 'api_private.admin_review_needs_human(g.source_keys,item.item,g.read_risk,stage.work_stage,g.read_escalated)';
 old_item_join constant text := $join$  CROSS JOIN LATERAL (
   SELECT c.item FROM public.admin_review_cases c WHERE c.id=g.representative_id OFFSET 0
  ) item
$join$;
begin
 if strpos(definition, old_classification)=0
  or strpos(definition, old_item_join)=0
  or strpos(definition, 'WITH live AS MATERIALIZED')=0
  or strpos(definition, 'SELECT c.*,')=0
  or strpos(definition, 'WHERE n.spec IS NULL OR NOT EXISTS')=0 then
  raise exception 'Grouped worklist projection contract changed';
 end if;

 definition := replace(definition, 'WITH live AS MATERIALIZED', 'WITH live AS NOT MATERIALIZED');
 definition := replace(definition, 'SELECT c.*,',
  'SELECT c.id,c.spec,c.queue_type,c.created_at,c.updated_at,c.confidence,c.risk,c.source_keys,c.member_count,c.static_human,');
 definition := replace(definition, 'WHERE n.spec IS NULL OR NOT EXISTS', 'WHERE NOT EXISTS');
 definition := replace(definition, old_item_join, '');
 definition := replace(definition, old_classification, $classify$CASE
    WHEN stage.work_stage='research' THEN false
    WHEN g.read_escalated THEN true
    WHEN g.read_risk=representative.risk AND g.source_keys <@ representative.source_keys
      AND representative.source_keys <@ g.source_keys THEN representative.static_human
    ELSE (SELECT api_private.admin_review_needs_human(
       g.source_keys,c.item,g.read_risk,stage.work_stage,g.read_escalated
      ) FROM public.admin_review_cases c WHERE c.id=g.representative_id)
   END$classify$);
 execute definition;
end
$patch$;

-- Production first-page reads can exceed five seconds during database load.
alter function public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)
 set statement_timeout = '12s';
notify pgrst, 'reload schema';
commit;
