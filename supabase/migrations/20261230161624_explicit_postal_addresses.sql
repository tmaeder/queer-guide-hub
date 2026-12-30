-- Regional settlement evidence is weaker than a municipal polygon. Require
-- the full US city/state/ZIP ending in addition to the resolver's spatial checks.
create function api_private.explicit_us_locality(locality text, region text, postal text, street text, evidence jsonb)
returns boolean language sql stable strict parallel safe security invoker set search_path='' as $fn$
 select coalesce(
  region ~ '^US-[A-Z]{2}$' and postal ~ '^[0-9]{5}$'
  and evidence->>'postal_code'=postal and evidence->>'locality'=locality
  and evidence->>'region'=region and evidence->>'geonames_id' ~ '^[1-9][0-9]*$'
  and length(trim(locality))>=3 and locality !~ '[,0-9]'
  and length(normalized)>length(suffix)
  and (right(normalized,length(suffix))=suffix
    or right(normalized,length(suffix)-1)=replace(suffix,upper(locality)||',',upper(locality))),false)
 from (
  select regexp_replace(upper(regexp_replace(trim(street),'[[:space:]]+',' ','g')),
           ', (USA|UNITED STATES)$','') normalized,
         ', '||upper(locality)||', '||right(region,2)||' '||postal suffix
 ) addr
$fn$;
revoke all on function api_private.explicit_us_locality(text,text,text,text,jsonb) from public,anon,authenticated;

do $patch$
declare
 src text:=pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure);
 anchor text:=$old$api_private.verified_postal_locality(n.name,n.postal_code,n.address,c.field_provenance->'verified_postal_locality')$old$;
begin
 if array_length(string_to_array(src,anchor),1)<>2 or position('explicit_us_locality' in src)>0 then
  raise exception 'Unexpected postal resolver';
 end if;
 execute replace(src,anchor,'('||anchor||$add$
   or api_private.explicit_us_locality(n.name,n.region_code,n.postal_code,n.address,c.field_provenance->'verified_settlement'))$add$);
end $patch$;
