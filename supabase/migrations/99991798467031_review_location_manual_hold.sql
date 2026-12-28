-- An explicit manual hold also protects intentionally empty location fields.
do $patch$
declare
  definition text := pg_get_functiondef('api_private.prefill_new_review_location()'::regprocedure);
  previous text := E'begin\n  if tg_op = ''UPDATE'' then';
  revised text := E'begin\n  if new.ai_validation_result->>''manual_hold'' = ''true'' then\n    return new;\n  end if;\n\n  if tg_op = ''UPDATE'' then';
begin
  if position(revised in definition) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous, '')) <> length(previous) then
    raise exception 'Expected one location prefill entry point';
  end if;
  execute replace(definition, previous, revised);
end
$patch$;

-- Feed city labels can use registered aliases such as "Washington DC".
do $patch$
declare
  definition text := pg_get_functiondef('public.city_pick_in_country(uuid,text,text,boolean)'::regprocedure);
  previous text := E'  if v_ids is null then\n    return null;\n  end if;';
  revised text := $replacement$  if v_ids is null then
    select array_agg(distinct c.id) into v_ids
      from public.city_aliases a
      join public.cities c on c.id = a.city_id
     where a.alias_key = public.city_canonical_key(v_name)
       and c.country_id = p_country_id
       and c.duplicate_of_id is null
       and (not p_exclude_tmp or c.slug is null or c.slug not like 'tmp-%');
  end if;

  if v_ids is null then
    return null;
  end if;$replacement$;
begin
  if position(revised in definition) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous, '')) <> length(previous) then
    raise exception 'Expected one unmatched city lookup';
  end if;
  execute replace(definition, previous, revised);
end
$patch$;

-- Repair only the confirmed, unlinked venues found in the production import.
update public.venues v
set city_id = c.id, updated_at = now()
from public.cities c
where c.id = '9f2a78c4-a3f5-4cb3-ba05-053052c98643'
  and c.duplicate_of_id is null
  and v.id in ('a031cc0f-23ac-4519-87ee-a7a0fe15c75d', '14d034b6-1315-40d2-9f74-1bb8f79f98cc')
  and v.city_id is null and v.country_id = c.country_id
  and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude) < 10000;
