-- Read-only reviewer context for a *current* exact city boundary finding.
-- Natural Earth's 1:10m linework is generalized, not official point-level
-- municipal evidence. 3km is a triage label only, never an accuracy tolerance,
-- confirmation, auto-close or location correction. Even a true coordinate
-- error may be very near a border (e.g. Gersau). Do not change any queue view,
-- fingerprint, stored verification, hard-blocker flag or decision.
create or replace function api_private.get_city_boundary_review_context(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q record; c record; p record; point extensions.geometry; edge_m float8; hit_count integer;
 current_evidence text; assessment text; ref_name text; ref_url text;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 select s.entity_id,s.details into q from public.review_queue s
  where s.id=p_review_id and s.review_type='city_link_conflict' and s.entity_type='city'
  and s.status in('pending','open','pending_review','review')
  and s.details->>'reason' in('city region boundary','city country boundary')
  and s.details->'restricted'='false'::jsonb
  and not (s.details ?| array['member_ids','member_count','mapping_source']);
 if not found then return null; end if;
 select city.id,city.latitude,city.longitude,city.region_code,k.code into c
 from public.cities city join public.countries k on k.id=city.country_id
 where city.id=q.entity_id and city.duplicate_of_id is null and city.shell_status<>'ghost'
  and city.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
  and city.latitude between -90 and 90 and city.longitude between -180 and 180
  and (city.latitude<>0 or city.longitude<>0);
 if not found then return jsonb_build_object('assessment','unavailable'); end if;
 point:=extensions.st_setsrid(extensions.st_makepoint(c.longitude::float8,c.latitude::float8),4326);
 select b.boundary_id,b.polygon_country,b.region_code,g.source,g.source_version,g.geom into p
 from public.city_region_polygon_lookup(c.code,point) b join public.geo_boundaries g on g.id=b.boundary_id;
 if not found then return jsonb_build_object('assessment','stale'); end if;
 current_evidence:=md5(concat_ws('|',c.id,c.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country));
 if current_evidence is distinct from q.details->>'evidence' then
  return jsonb_build_object('assessment','stale'); end if;
 -- Only canonical city points, never venue/event/group member coordinates.
 -- Return no coordinates, geometry, address, member IDs or source URLs that
 -- contain a point. The fixed reference is only a documentation starting point.
 select count(*) into hit_count from public.geo_boundaries g
 where g.boundary_kind='admin1' and extensions.st_intersects(g.geom,point);
 edge_m:=extensions.st_distance(point::extensions.geography,extensions.st_boundary(p.geom)::extensions.geography);
 assessment:=case when hit_count>1 then 'overlapping_polygons'
  when p.source='natural_earth' and edge_m is not null and edge_m<=3000 then 'near_generalized_boundary'
  when p.source='natural_earth' and edge_m is not null then 'interior_disagreement'
  else 'unavailable' end;
 case c.code
  when 'CH' then ref_name:='swisstopo — official municipal boundaries';ref_url:='https://docs.geo.admin.ch/access-data/identify-features.html';
  when 'US' then ref_name:='U.S. Census Bureau — TIGERweb boundaries';ref_url:='https://tigerweb.geo.census.gov/tigerwebmain/TIGERweb_restmapservice.html';
  when 'DE' then ref_name:='BKG — official administrative areas';ref_url:='https://gdz.bkg.bund.de/index.php/default/digitale-geodaten/verwaltungsgebiete.html';
  when 'NL' then ref_name:='PDOK / Kadaster — official administrative areas';ref_url:='https://www.pdok.nl/introductie/-/article/bestuurlijke-gebieden';
  else ref_name:=null;ref_url:=null;
 end case;
 return jsonb_strip_nulls(jsonb_build_object('assessment',assessment,'source',p.source,
  'source_version',p.source_version,'scale',case when p.source='natural_earth' then '1:10m' end,
  'edge_distance_m',case when edge_m is not null then ceil(edge_m::numeric/100)*100 end,
  'reference_name',ref_name,'reference_url',ref_url));
end;
$fn$;
revoke all on function api_private.get_city_boundary_review_context(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_city_boundary_review_context(p_review_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.get_city_boundary_review_context(p_review_id)
$fn$;
revoke all on function public.get_city_boundary_review_context(uuid) from public,anon;
grant execute on function public.get_city_boundary_review_context(uuid) to authenticated;
