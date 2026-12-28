-- An ambiguous unqualified name is not evidence for an independently
-- conflicting region. The GayCities Buenos Aires event receipt carries a city
-- identity and country, no region or geometry; the downstream legacy state
-- string must not be interpreted as an asserted Buenos Aires Province.
-- This is not an event location verification or a change to source records.
-- See https://www.argentina.gob.ar/pais/provincias (CABA and province distinct).
create or replace function api_private.city_link_gaycities_capital_hint_ambiguous(p_event uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists (
  select 1 from public.events e
  join public.cities c on c.id=e.city_id
  join public.countries k on k.id=c.country_id
  join public.event_sources s on s.event_id=e.id
  where e.id=p_event and e.duplicate_of_id is null and not e.safety_gated
   and not e.gated_location_private and e.country_id=c.country_id and k.code='AR'
   and c.duplicate_of_id is null and c.region_code='AR-C' and c.geonames_id=3435910
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and lower(trim(c.name))='buenos aires' and lower(trim(e.city))='buenos aires'
   and lower(trim(e.state))='buenos aires'
   and (e.city_raw is null or lower(trim(e.city_raw))='buenos aires')
   and e.data_source='gaycities' and s.source_slug='gaycities'
   and s.source_url ~ '^https://buenosaires\.gaycities\.com/'
   and s.payload#>>'{raw,subdomain}'='buenosaires'
   and jsonb_typeof(s.payload#>'{raw,jsonLd}')='object'
   and coalesce(jsonb_typeof(s.payload#>'{raw,jsonLd,location}'),'null') in('object','null')
   and coalesce(jsonb_typeof(s.payload#>'{raw,jsonLd,location,address}'),'null') in('object','null')
   and lower(trim(s.payload#>>'{normalized,location,city}'))='buenos aires'
   and s.payload#>>'{normalized,location,country_code}'='AR'
   and s.payload#>>'{normalized,location,country}'='AR'
   and nullif(trim(s.payload#>>'{raw,jsonLd,location,address,addressRegion}'),'') is null
   and (nullif(trim(s.payload#>>'{raw,jsonLd,location,address,addressLocality}'),'') is null
      or lower(trim(s.payload#>>'{raw,jsonLd,location,address,addressLocality}'))='buenos aires')
   and (nullif(trim(s.payload#>>'{raw,jsonLd,location,address,addressCountry}'),'') is null
      or lower(trim(s.payload#>>'{raw,jsonLd,location,address,addressCountry}')) in('ar','argentina'))
   and nullif(trim(s.payload#>>'{normalized,location,state}'),'') is null
   and nullif(trim(s.payload#>>'{normalized,location,region}'),'') is null
   and nullif(trim(s.payload#>>'{normalized,location,region_code}'),'') is null
   and coalesce(s.payload#>>'{normalized,location,address}','') !~* '(provincia( de)? buenos aires|buenos aires province|AR-B([ ,]|$))'
   and coalesce(s.payload#>>'{raw,jsonLd,location,address,streetAddress}','') !~* '(provincia( de)? buenos aires|buenos aires province|AR-B([ ,]|$))'
   and coalesce(s.payload#>'{raw,jsonLd,location,geo}','null')='null'::jsonb
   and s.payload#>>'{normalized,location,lat}' is null
   and s.payload#>>'{normalized,location,lng}' is null
   -- An inherited centroid is not positive geographic evidence. If the current
   -- point differs from it, retain normal review for independent geometry.
   and ((e.latitude is null and e.longitude is null)
      or (e.latitude=c.latitude and e.longitude=c.longitude))
   -- No other publisher or distinct receipt may assert a different location.
   and not exists(select 1 from public.event_sources other where other.event_id=e.id and other.id<>s.id)
 );
$fn$;
revoke all on function api_private.city_link_gaycities_capital_hint_ambiguous(uuid) from public,anon,authenticated,service_role;

-- Only suppress that one unsupported region-conflict inference; independent
-- country, settlement, merge, distance and polygon checks are unchanged. The
-- normal scheduled reconciler retains its group fingerprints and audit path.
-- Do not run it here or modify historical records/review rows.
do $patch$
declare
 d text; code text;
 a constant text:=$anchor$and h.wanted<>coalesce(public.geo_subdivision_root(c.region_code),c.region_code) then 'region conflict'$anchor$;
 b constant text:=$replacement$and h.wanted<>coalesce(public.geo_subdivision_root(c.region_code),c.region_code)
        and case when r.src='event' and c.code='AR' and c.region_code='AR-C' and h.wanted='AR-B'
          then not api_private.city_link_gaycities_capital_hint_ambiguous(r.id) else true end
        then 'region conflict'$replacement$;
begin
 d:=pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure);
 code:=regexp_replace(pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure),'--[^' || chr(10) || ']*','','g');
 if position(b in code)>0 then return; end if;
 if (length(code)-length(replace(code,a,'')))/length(a)<>1
 or (length(d)-length(replace(d,a,'')))/length(a)<>1 then
  raise exception 'City-link region-conflict detector changed';
 end if;
 execute replace(d,a,b);
end;
$patch$;
