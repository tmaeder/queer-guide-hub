-- Preserve redirects alongside festival brands in expiring Trash snapshots.
do $migration$
declare definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('api_private.assert_content_delete_unused(text,text,jsonb)'::regprocedure);
  anchor := $old$and not (p_type = 'landmark' and cl.relname = 'geo_landmark_profiles')$old$;
  replacement := anchor || E'\n      ' || $new$and not (p_type = 'festivals' and ns.nspname = 'public' and cl.relname = 'festival_slug_redirects')$new$;
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Delete dependency guard changed'; end if;
    execute replace(definition,anchor,replacement);
  end if;

  definition := pg_get_functiondef('api_private.delete_entity(text,uuid,text)'::regprocedure);
  anchor := $old$case when p_type='landmark' then jsonb_build_object('geo_places',v_row,'geo_landmark_profiles',v_profile) else v_row end$old$;
  replacement := $new$case when p_type='festivals' then jsonb_build_object('festivals',v_row,'redirects',
            (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from public.festival_slug_redirects r where festival_id=p_id))
          when p_type='landmark' then jsonb_build_object('geo_places',v_row,'geo_landmark_profiles',v_profile) else v_row end$new$;
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Delete snapshot changed'; end if;
    execute replace(definition,anchor,replacement);
  end if;

  definition := pg_get_functiondef('api_private.restore_deleted_entity(bigint)'::regprocedure);
  anchor := $old$using case when v_audit.entity_type='landmark' then v_audit.row_snapshot->'geo_places' else v_audit.row_snapshot end;$old$;
  replacement := $new$using case when v_audit.entity_type='festivals' and v_audit.row_snapshot ? 'festivals'
      then v_audit.row_snapshot->'festivals'
      when v_audit.entity_type='landmark' then v_audit.row_snapshot->'geo_places' else v_audit.row_snapshot end;$new$;
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Restore snapshot changed'; end if;
    definition := replace(definition,anchor,replacement);
    anchor := $old$get diagnostics v_n = row_count;$old$;
    replacement := anchor || E'\n' || $new$    if v_audit.entity_type='festivals' and v_audit.row_snapshot ? 'redirects' then
      insert into public.festival_slug_redirects
      select * from jsonb_populate_recordset(null::public.festival_slug_redirects,v_audit.row_snapshot->'redirects');
    end if;$new$;
    if position(anchor in definition)=0 then raise exception 'Restore row count changed'; end if;
    execute replace(definition,anchor,replacement);
  end if;
end $migration$;
notify pgrst,'reload schema';
