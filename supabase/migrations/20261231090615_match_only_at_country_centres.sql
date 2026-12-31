-- A rounded country centre is not evidence for creating a settlement.
-- Use the existing match-only text path and retain the retry key for the original point.
do $patch$
declare
 src text:=pg_get_functiondef('public.run_entity_location_fill(integer)'::regprocedure);
 anchor constant text:=$old$      v_ckey := md5(r.city_txt||v_lat::text||v_lng::text);
      begin$old$;
 tail constant text:=$old$      end;
    end if;

    -- City from name alone (no coordinates anywhere): match an existing city only.
    if v_city is null and v_lat is null and r.city_txt is not null and r.text_country is not null then$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or array_length(string_to_array(src,tail),1)<>2
    or position('false, ''system'', rtrim(r.tbl' in src)=0 then
  raise exception 'Unexpected location fill resolver';
 end if;
 src:=replace(src,anchor,$new$      v_ckey := md5(r.city_txt||v_lat::text||v_lng::text);
      if exists(select from public.countries k where k.id=r.country_id
         and k.latitude is not null and k.longitude is not null and v_lng is not null
         and public.haversine_m(v_lat,v_lng,k.latitude,k.longitude)<=15) then
        v_cres := 'country_default';
      else
      begin$new$);
 execute replace(src,tail,$new$      end;
      end if;
    end if;

    -- Without an independent point, match an existing city only.
    if v_city is null and (v_lat is null or v_cres='country_default')
       and r.city_txt is not null and r.text_country is not null then$new$);
end $patch$;
