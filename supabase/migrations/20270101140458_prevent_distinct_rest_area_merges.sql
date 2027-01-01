-- Identical imported pins do not establish identity for highway rest areas.
-- Check the primary source before the merge moves any children.
do $patch$
declare
 src text:=pg_get_functiondef('public._venue_merge_core(uuid,uuid,uuid)'::regprocedure);
 anchor text:=$anchor$if v_drop_dup is not null then raise exception 'drop venue already merged'; end if;$anchor$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position('distinct rest area mileposts' in src)>0
 then raise exception 'Unexpected venue merge definition';end if;
 execute replace(src,anchor,anchor||$guard$
  if exists (
    with markers as (
      select v.id,v.country_id,lower(trim(s.payload#>>'{raw,state}')) region,
        regexp_match(lower(trim(s.payload#>>'{raw,street}')),
          '^interstate +([0-9]+) +(westbound|eastbound|northbound|southbound) +(exit +)?milepost +([0-9]{1,4}([.][0-9]+)?)$') marker
      from public.venues v join public.venue_sources s on s.venue_id=v.id
      where v.id in (p_keep_id,p_drop_id) and v.data_source='refuge-restrooms'
        and s.source_slug=v.data_source and s.is_primary and s.source_entity_id=v.external_id
        and lower(s.payload#>>'{raw,name}') like '%rest area%'
    )
    select from markers a join markers b on a.country_id=b.country_id and a.region=b.region
    where a.id=p_keep_id and b.id=p_drop_id and a.region<>''
      and a.marker[1]=b.marker[1] and a.marker[2]=b.marker[2]
      and abs(a.marker[4]::numeric-b.marker[4]::numeric)>=2
  ) then raise exception 'distinct rest area mileposts'; end if;
$guard$);
end $patch$;
