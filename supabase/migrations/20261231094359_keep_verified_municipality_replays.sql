-- Accept municipality receipts only for a same-region replay of a stale city link.
do $patch$
declare
  src text := pg_get_functiondef('api_private.keep_verified_location_replay()'::regprocedure);
  anchor constant text := $old$q.details->>'rule'='verified_location_221'$old$;
begin
  if array_length(string_to_array(src,anchor),1) <> 2 then
    raise exception 'Unexpected location receipt guard';
  end if;
  execute replace(src,anchor,$new$(q.details->>'rule'='verified_location_221'
     or (q.details->>'rule'='verified_municipality_202'
         and old.city_id<>new.city_id and old.state=new.state))$new$);
end $patch$;
