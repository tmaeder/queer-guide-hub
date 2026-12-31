-- A split group can leave its old city ID behind. A label-only replay still
-- needs both membership in the resolved group and an exact per-venue receipt.
do $patch$
declare
  src text := pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure);
  group_anchor constant text := $old$q.entity_type='city' and q.entity_id=new.city_id$old$;
  rule_anchor constant text := $old$q.details->>'rule'='verified_location_221'$old$;
begin
  if array_length(string_to_array(src,group_anchor),1) <> 2
     or array_length(string_to_array(src,rule_anchor),1) <> 2 then
    raise exception 'Unexpected location receipt guard';
  end if;
  src := replace(src,group_anchor,$new$q.entity_type='city' and
       (q.entity_id=new.city_id or (q.details->>'rule'='verified_capital_195'
         and old.city_id=new.city_id and old.city<>new.city))$new$);
  execute replace(src,rule_anchor,$new$q.details->>'rule'='verified_location_221'
     or (q.details->>'rule'='verified_capital_195' and q.entity_type='city'
         and (q.details->'member_ids') ? old.id::text)$new$);
end $patch$;
