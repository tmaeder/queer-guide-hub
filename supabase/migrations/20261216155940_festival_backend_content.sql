-- 99991797436577_festival_backend_content
--
-- TODO: why this migration exists.

-- Festival brands use the same guarded and recoverable deletion as other CMS records.
do $migration$
declare definition text;
  anchor text := $mapping$when 'cultural_assignments' then 'cultural_assignments'$mapping$;
  addition text := $mapping$when 'festivals' then 'festivals'$mapping$;
begin
  definition := pg_get_functiondef('api_private.delete_entity(text,uuid,text)'::regprocedure);
  if position(addition in definition)=0 then
    if position(anchor in definition)=0 then
      raise exception 'Content delete dispatcher changed; festival support was not applied';
    end if;
    execute replace(definition,anchor,anchor||E'\n    '||addition);
  end if;
end $migration$;

-- A newly created brand must participate in the public directory's identity contract.
create or replace function api_private.set_festival_brand_identity()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
  if new.brand_key is null then
    new.brand_key := public.dedup_despace(public.festival_brand_name(new.name));
  end if;
  return new;
end $function$;
revoke all on function api_private.set_festival_brand_identity() from public,anon,authenticated;
drop trigger if exists festival_brand_identity on public.festivals;
create trigger festival_brand_identity before insert on public.festivals
for each row execute function api_private.set_festival_brand_identity();
notify pgrst,'reload schema';
