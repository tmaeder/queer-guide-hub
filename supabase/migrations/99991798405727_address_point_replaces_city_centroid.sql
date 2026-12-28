-- An event without coordinates gets its city's midpoint (run_event_geo_fill,
-- provenance `derived:city_centroid`, confidence 0.3). The address matcher then
-- found the house, saw a position more than 50 m away and recorded
-- `existing_coordinate_conflict`: 896 upcoming events had a verified address point
-- that never reached the row, and "Directions" led to the city centre.
--
-- The midpoint is a stand-in, so a verified address point may replace it. Every
-- other existing value stays fill-only. The provenance stamp changes with the
-- value, otherwise the new point would still read as a midpoint.

create or replace function public.event_has_city_centroid(p_row jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  -- The value has to match too: after a manual correction the old stamp may remain.
  select coalesce(
    p_row->>'latitude' is not null and p_row->>'longitude' is not null
    and p_row#>>'{field_provenance,latitude,source}' = 'derived:city_centroid'
    and p_row#>>'{field_provenance,longitude,source}' = 'derived:city_centroid'
    and abs((p_row->>'latitude')::numeric - (p_row#>>'{field_provenance,latitude,value}')::numeric) < 0.000001
    and abs((p_row->>'longitude')::numeric - (p_row#>>'{field_provenance,longitude,value}')::numeric) < 0.000001,
    false)
$function$;

revoke all on function public.event_has_city_centroid(jsonb) from public, anon, authenticated;
grant execute on function public.event_has_city_centroid(jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.apply_entity_location(p_table text, p_id uuid, p_fingerprint text, p_patch jsonb, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb; after_row jsonb; patch jsonb:='{}'; actual_patch jsonb:='{}'; k text; v jsonb; assignments text;
  replace_point boolean; provenance jsonb:='{}'; source_name text;
begin
 if p_table not in ('organizations','venues','hotels','events') then raise exception 'Unsupported entity'; end if;
 execute format('select to_jsonb(t) from public.%I t where id=$1 for update',p_table) into r using p_id;
 if r is null or r->>'duplicate_of_id' is not null or public.entity_location_fingerprint(r)<>p_fingerprint then
   return jsonb_build_object('stale',true,'filled',0);
 end if;
 replace_point:=p_table='events' and p_patch->>'latitude' is not null and p_patch->>'longitude' is not null
   and public.event_has_city_centroid(r);
 for k,v in select key,value from jsonb_each(p_patch) loop
   if k=any(array['address','city_id','country_id','postal_code','latitude','longitude','timezone','state'])
      and v<>'null'::jsonb and nullif(btrim(v#>>'{}'),'') is not null
      and (nullif(btrim(r->>k),'') is null or (replace_point and k in ('latitude','longitude')))
      then patch:=patch||jsonb_build_object(k,v); end if;
 end loop;
 if patch='{}'::jsonb then return jsonb_build_object('filled',0,'fingerprint',public.entity_location_fingerprint(r),'row',r); end if;
 select string_agg(format('%I=p.%I',key,key),',') into assignments from jsonb_each(patch);
 if p_table='events' and patch ? 'latitude' and patch ? 'longitude' then
   source_name:=case when p_source like '{%' then p_source::jsonb->>'provider' else p_source end;
   provenance:=jsonb_build_object(
     'latitude',jsonb_build_object('value',patch->'latitude','source',source_name,'confidence',0.9,'at',now()),
     'longitude',jsonb_build_object('value',patch->'longitude','source',source_name,'confidence',0.9,'at',now()));
   assignments:=assignments||',field_provenance=coalesce(t.field_provenance,''{}''::jsonb)||$3';
 end if;
 execute format('update public.%I t set %s,updated_at=now() from jsonb_populate_record(null::public.%I,$1) p where t.id=$2 and $3 is not null returning to_jsonb(t)',p_table,assignments,p_table)
 into after_row using patch,p_id,provenance;
 if after_row is null then
   insert into public.entity_location_audit(entity_table,entity_id,source,before_data,patch)
   values(p_table,p_id,p_source||':blocked_by_location_policy',r,'{}');
   return jsonb_build_object('filled',0,'blocked',true,'fingerprint',public.entity_location_fingerprint(r),'row',r);
 end if;
 for k,v in select key,value from jsonb_each(patch) loop
   if nullif(btrim(after_row->>k),'') is not null then actual_patch:=actual_patch||jsonb_build_object(k,after_row->k); end if;
 end loop;
 insert into public.entity_location_audit(entity_table,entity_id,source,before_data,patch) values(p_table,p_id,p_source,r,actual_patch);
 return jsonb_build_object('filled',(select count(*) from jsonb_object_keys(actual_patch)),'patch',actual_patch,
   'fingerprint',public.entity_location_fingerprint(after_row),'row',after_row);
end $function$;

revoke all on function public.apply_entity_location(text, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_entity_location(text, uuid, text, jsonb, text) to service_role;

do $verify$
begin
  if not public.event_has_city_centroid('{"latitude":25.7617,"longitude":-80.1918,"field_provenance":{"latitude":{"value":25.7617,"source":"derived:city_centroid"},"longitude":{"value":-80.1918,"source":"derived:city_centroid"}}}') then
    raise exception 'a stamped, unchanged midpoint is not recognised';
  end if;
  if public.event_has_city_centroid('{"latitude":25.7655,"longitude":-80.2181,"field_provenance":{"latitude":{"value":25.7617,"source":"derived:city_centroid"},"longitude":{"value":-80.1918,"source":"derived:city_centroid"}}}')
     or public.event_has_city_centroid('{"latitude":25.7655,"longitude":-80.2181}') then
    raise exception 'a corrected or unstamped position counts as a midpoint';
  end if;
  if has_function_privilege('anon','public.apply_entity_location(text,uuid,text,jsonb,text)','execute')
     or has_function_privilege('authenticated','public.apply_entity_location(text,uuid,text,jsonb,text)','execute') then
    raise exception 'apply_entity_location is reachable from the public API';
  end if;
end $verify$;
