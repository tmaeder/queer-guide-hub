begin;

do $patch$
declare
 landing text:=pg_get_functiondef('api_private.get_admin_review_grouped_landing(text[],jsonb,integer,integer)'::regprocedure);
 worklist text:=pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure);
 overlay_call constant text:='ARRAY(SELECT id FROM changed_cases),ARRAY(SELECT id FROM changed_groups))';
 source_call constant text:='v_sources text[] := public.admin_review_authorized_source_keys();';
 title_call constant text:=$title$ELSE api_private.review_proposal_group_title(item#>'{meta,review_group}',item->>'title') END$title$;
begin
 if strpos(landing,'hydrated AS (')=0 or strpos(landing,overlay_call)=0
  or strpos(landing,title_call)=0 or strpos(worklist,source_call)=0
  or strpos(landing,'LANGUAGE sql')=0 or strpos(landing,'AS $function$')=0
  or strpos(landing,') counts;')=0 then
  raise exception 'Unexpected grouped review reader definition';
 end if;

 -- Compute the composed item once, then read its fields from the resulting row.
 landing:=replace(landing,'hydrated AS (','hydrated AS MATERIALIZED (');
 landing:=replace(landing,overlay_call,overlay_call||'
  WHERE EXISTS (SELECT 1 FROM changed_cases) OR EXISTS (SELECT 1 FROM changed_groups)');
 landing:=replace(landing,title_call,$title$WHEN item#>'{meta,review_group}' IS NOT NULL
    THEN api_private.review_proposal_group_title(item#>'{meta,review_group}',item->>'title')
    ELSE item->>'title' END$title$);
 -- Keep the generic plan across requests that reuse a PostgREST connection.
 landing:=replace(landing,'LANGUAGE sql','LANGUAGE plpgsql');
 landing:=replace(landing,'AS $function$',E'AS $function$\nbegin\n return (');
 execute replace(landing,') counts;',E') counts);\nend;');

 -- The staff-checked summary already contains every active authorized source,
 -- including empty sources. Reuse its authorization result for the same read.
 execute replace(worklist,source_call,$sources$v_sources text[] := ARRAY(
  SELECT source->>'key' FROM jsonb_array_elements(v_summary->'sources') AS source
 );$sources$);
end
$patch$;

commit;
