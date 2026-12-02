-- Retain the server-selected festival when a verified official announcement opens its next edition.
do $patch$
declare definition text:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 marker text:='  -- The server-selected edition survives the canonical staging commit.';
 addition text:=$body$  IF v_stage.source_name='festival-programme'
    AND v_norm->'metadata'->>'edition_candidate'='true'
    AND EXISTS (SELECT 1 FROM public.festivals f WHERE f.id=(v_norm->'metadata'->>'festival_id')::uuid
      AND f.listed AND f.merged_into_id IS NULL) THEN
    UPDATE public.events SET festival_id=(v_norm->'metadata'->>'festival_id')::uuid
      WHERE id=v_result_id AND parent_event_id IS NULL;
  END IF;

$body$;
begin
 if position(addition in definition)=0 then
  if position(marker in definition)=0 then raise exception 'Official programme commit contract missing'; end if;
  execute replace(definition,marker,addition||marker);
 end if;
end $patch$;
