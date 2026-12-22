-- admin_review_item looks up the same active source view and selects
-- to_jsonb(u) by id. Keep the authorized row already read for the group key
-- instead of planning and executing a second query per proposal, twice per save.
do $patch$
declare
 definition text := pg_get_functiondef('api_private.review_proposal_group_members(jsonb)'::regprocedure);
 old_query text := $old$execute format('select coalesce(jsonb_agg(public.admin_review_item($1,u.id)),''[]'') from public.%I u
   where u.entity_id=$2 and api_private.review_proposal_group_spec(to_jsonb(u))->>''key''=$3',r.view_name)
   into rows using r.queue_key,(p_spec->>'entity_id')::uuid,p_spec->>'key';$old$;
begin
 if position(old_query in definition)=0 then raise exception 'Review member lookup changed'; end if;
 execute replace(definition,old_query,$new$execute format('select coalesce(jsonb_agg(to_jsonb(u)),''[]'') from public.%I u
   where u.entity_id=$1 and api_private.review_proposal_group_spec(to_jsonb(u))->>''key''=$2',r.view_name)
   into rows using (p_spec->>'entity_id')::uuid,p_spec->>'key';$new$);
end $patch$;
