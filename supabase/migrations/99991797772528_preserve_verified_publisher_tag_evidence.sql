-- A subtitle like "Not Another Drag Show" can trigger the native text veto
-- even when the publisher explicitly describes a drag programme. Permit only
-- a fingerprinted, approved publisher decision during a native legacy rebuild.
do $patch$
declare
  definition text := pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure);
  guard constant text := 'AND EXISTS(SELECT 1 FROM public.entity_tag_rules r WHERE r.tag_id=v_id';
begin
  if (length(definition)-length(replace(definition,guard,'')))/length(guard)<>1 then
    raise exception 'Native contradiction guard changed';
  end if;
  execute replace(definition,guard,$guard$
     AND NOT (CASE WHEN v_legacy AND v_type='event' AND TG_OP='UPDATE' AND auth.uid() IS NULL
       AND coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','service_role')='service_role'
       AND v_row->>'title' IS NOT DISTINCT FROM v_old->>'title'
       AND v_row->>'description' IS NOT DISTINCT FROM v_old->>'description'
     THEN EXISTS (
       SELECT 1 FROM public.tag_suggestions candidate
       CROSS JOIN LATERAL (SELECT api_private.tag_review_automation_context(candidate.id,false,true) AS context) reviewed
       WHERE candidate.entity_type=v_type AND candidate.entity_id=NEW.id AND candidate.tag_id=v_id
         AND candidate.source='entity-tag-rules-v1' AND candidate.status='pending'
         AND candidate.metadata->>'origin'='contradictory-source'
         AND reviewed.context->>'eligible'='true'
         AND reviewed.context#>>'{publisher_review,verdict}'='approve'
     ) ELSE false END)
     $guard$||guard);
end $patch$;
