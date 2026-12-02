-- A stable organiser occurrence ID may publish a corrected clock. Keep the canonical event.
do $patch$
declare definition text:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 marker text:='  -- The server-selected edition survives the canonical staging commit.';
 addition text:=$body$  -- Exact structured dates may update this official source's mapped occurrence.
  IF v_stage.source_name='festival-programme' AND v_existing_id IS NOT NULL
    AND v_norm->'metadata'->>'extraction_method'='structured'
    AND v_norm->'metadata'->>'date_precision'='datetime' THEN
    UPDATE public.events SET start_date=v_start,end_date=coalesce(v_end,end_date),
      timezone=coalesce(v_timezone,timezone),
      field_provenance=coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object(
        'start_date',jsonb_build_object('source',v_website,'value',v_start,'precision','minute','at',now()))
    WHERE id=v_result_id AND (start_date IS DISTINCT FROM v_start
      OR (v_end IS NOT NULL AND end_date IS DISTINCT FROM v_end));
  END IF;

$body$;
begin
 if position(addition in definition)=0 then
  if position(marker in definition)=0 then raise exception 'Official programme commit contract missing'; end if;
  execute replace(definition,marker,addition||marker);
 end if;
end $patch$;
