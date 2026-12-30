-- A copied city center cannot overrule an explicit contradictory region.
-- Keep distinct nearby points usable and reject reference-only candidates.
do $patch$
declare
 src text:=pg_get_functiondef('public.city_region_pick(uuid[],text,numeric,numeric,boolean)'::regprocedure);
 anchor text:=$old$if v_exact_n=1 then return query select v_exact,'match'::text; return; end if;$old$;
 replacement text:=$new$if v_exact_n=1 then
      if exists (
        select from public.cities c where c.id=v_exact and (
          c.field_provenance#>>'{city_place_audit,status}'='reference_only'
          or (c.latitude=p_lat and c.longitude=p_lng
              and c.region_code<>p_region_code
              and coalesce(public.geo_subdivision_root(c.region_code),c.region_code)<>p_region_code)
        )
      ) then
        return query select null::uuid,'ambiguous'::text; return;
      end if;
      return query select v_exact,'match'::text; return;
    end if;$new$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Unexpected city picker';end if;
 execute replace(src,anchor,replacement);
end $patch$;
