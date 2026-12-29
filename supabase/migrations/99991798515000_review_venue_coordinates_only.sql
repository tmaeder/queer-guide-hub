-- Reviewed coordinate-only correction for public standalone hotels.
-- The same distant-city review may mean a bad point rather than a wrong city.
-- Never change the city, address, identity, publication, or review decision.
create or replace function api_private.review_venue_coordinates_fingerprint(p_venue uuid,p_review uuid)
returns text language sql stable set search_path='' as $fn$
 select md5(to_jsonb(v)::text||to_jsonb(q)::text||to_jsonb(c)::text)
 from public.venues v join public.cities c on c.id=v.city_id
 join public.review_queue q on q.entity_id=v.id and q.id=p_review
 where v.id=p_venue
   and api_private.review_venue_location_current_evidence(v.id,q.id)=q.details->>'evidence'
   and v.category='hotel' and v.seo_indexable is true
   and (v.sensitivity_flags is null or v.sensitivity_flags in ('[]'::jsonb,'{}'::jsonb))
   and c.shell_status='real' and c.duplicate_of_id is null
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and lower(btrim(v.city))=lower(btrim(c.name))
   and lower(btrim(v.state))=lower(btrim(c.region_name))
   and nullif(btrim(v.address),'') is not null and length(btrim(v.address))>=6
   and lower(btrim(v.address))<>lower(btrim(v.name));
$fn$;
revoke all on function api_private.review_venue_coordinates_fingerprint(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function api_private.get_review_venue_coordinates_context(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q public.review_queue; v public.venues; fingerprint text;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 select * into q from public.review_queue where id=p_review_id;
 if not found then return null; end if;
 fingerprint:=api_private.review_venue_coordinates_fingerprint(q.entity_id,q.id);
 if fingerprint is null then return null; end if;
 select * into strict v from public.venues where id=q.entity_id;
 return jsonb_build_object('venue_id',v.id,'name',v.name,'city',v.city,'state',v.state,'country',v.country,
  'address',v.address,'latitude',v.latitude,'longitude',v.longitude,'updated_at',v.updated_at,
  'fingerprint',fingerprint,'evidence',q.details->>'evidence');
end;
$fn$;
revoke all on function api_private.get_review_venue_coordinates_context(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_review_venue_coordinates_context(p_review_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.get_review_venue_coordinates_context(p_review_id);
$fn$;
revoke all on function public.get_review_venue_coordinates_context(uuid) from public,anon,service_role;
grant execute on function public.get_review_venue_coordinates_context(uuid) to authenticated;

create or replace function api_private.save_review_venue_coordinates(p_review_id uuid,p_venue_id uuid,
 p_expected_fingerprint text,p_expected_evidence text,p_expected_updated_at timestamptz,
 p_latitude numeric,p_longitude numeric,p_coordinate_source_url text,p_identity_source_url text,
 p_source_note text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q public.review_queue; v public.venues; after_row public.venues; c public.cities;
 fingerprint text; cc text; point_codes text[];
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 if p_confirmed is distinct from true
   or coalesce(p_coordinate_source_url,'') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}(/[^[:space:]]*)?$'
   or coalesce(p_identity_source_url,'') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}(/[^[:space:]]*)?$'
   or length(p_coordinate_source_url)>2048 or length(p_identity_source_url)>2048
   or rtrim(p_coordinate_source_url,'/')=rtrim(p_identity_source_url,'/')
   or length(trim(coalesce(p_source_note,'')))<40 or length(p_source_note)>2000 then
  raise exception 'Confirm the exact public hotel using separate official coordinate and identity source URLs and evidence'; end if;
 if p_latitude is null or p_longitude is null or not(p_latitude between -90 and 90)
   or not(p_longitude between -180 and 180) or (p_latitude=0 and p_longitude=0)
   or p_latitude<>round(p_latitude,8) or p_longitude<>round(p_longitude,8) then
  raise exception 'Enter a valid coordinate pair with at most eight decimal places'; end if;
 select * into q from public.review_queue where id=p_review_id for update;
 if not found or q.entity_id is distinct from p_venue_id or q.entity_type<>'venue' then
  raise exception 'Review changed or unavailable' using errcode='PT409'; end if;
 select * into v from public.venues where id=q.entity_id for update;
 if not found or p_expected_updated_at is null or v.updated_at is distinct from p_expected_updated_at then
  raise exception 'Venue changed. Reload before saving.' using errcode='PT409'; end if;
 select * into c from public.cities where id=v.city_id for share;
 fingerprint:=api_private.review_venue_coordinates_fingerprint(v.id,q.id);
 if fingerprint is null or fingerprint is distinct from p_expected_fingerprint
   or q.details->>'evidence' is distinct from p_expected_evidence then
  raise exception 'Review changed or an ineligible/sensitive/linked place needs separate review' using errcode='PT409'; end if;
 select code into strict cc from public.countries where id=v.country_id;
 if upper(btrim(v.country)) is distinct from cc
   or coalesce(public.haversine_m(p_latitude,p_longitude,c.latitude,c.longitude),999999)>25000
   or public.haversine_m(p_latitude,p_longitude,c.latitude,c.longitude)<30 then
  raise exception 'Point must be an exact independently sourced hotel location in the existing city, not a city midpoint'; end if;
 select array_agg(distinct g.iso_a2::text order by g.iso_a2::text) into point_codes
 from public.geo_country_at(p_latitude,p_longitude,0) g where g.match_kind='contains';
 if point_codes is distinct from array[cc] then
  raise exception 'Point country is missing, ambiguous, or different from the existing country'; end if;
 -- Existing safety/identity/coordinate triggers remain active. Any unexpected
 -- field change rolls back the entire transaction, including trigger writes.
 update public.venues set latitude=p_latitude,longitude=p_longitude,updated_at=now()
 where id=v.id returning * into after_row;
 if after_row.id is distinct from v.id or after_row.latitude is distinct from p_latitude
  or after_row.longitude is distinct from p_longitude
  or (to_jsonb(after_row)-array['latitude','longitude','lat_f','lng_f','updated_at'])
      is distinct from (to_jsonb(v)-array['latitude','longitude','lat_f','lng_f','updated_at'])
  or exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
  or exists(select 1 from public.organizations o where o.primary_venue_id=v.id) then
  raise exception 'Unexpected venue change; no correction was saved' using errcode='PT409'; end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('venue',v.id,'review_venue_coordinates_only:v1',
  jsonb_build_object('latitude',v.latitude,'longitude',v.longitude,'updated_at',v.updated_at,'city_id',v.city_id,'country_id',v.country_id),
  jsonb_build_object('latitude',after_row.latitude,'longitude',after_row.longitude,'updated_at',after_row.updated_at,
   'review_id',q.id,'review_evidence',p_expected_evidence,'before_fingerprint',fingerprint,
   'reviewer',auth.uid(),'coordinate_source_url',p_coordinate_source_url,'identity_source_url',p_identity_source_url,
   'source_note',trim(p_source_note)));
 -- Normal review reconciliation decides whether the finding is now satisfied.
 return jsonb_build_object('venue_id',after_row.id,'latitude',after_row.latitude,'longitude',after_row.longitude,
  'updated_at',after_row.updated_at);
end;
$fn$;
revoke all on function api_private.save_review_venue_coordinates(uuid,uuid,text,text,timestamptz,numeric,numeric,text,text,text,boolean) from public,anon,authenticated,service_role;
create or replace function public.save_review_venue_coordinates(p_review_id uuid,p_venue_id uuid,
 p_expected_fingerprint text,p_expected_evidence text,p_expected_updated_at timestamptz,
 p_latitude numeric,p_longitude numeric,p_coordinate_source_url text,p_identity_source_url text,
 p_source_note text,p_confirmed boolean)
returns jsonb language sql security definer set search_path='' as $fn$
 select api_private.save_review_venue_coordinates(p_review_id,p_venue_id,p_expected_fingerprint,p_expected_evidence,
  p_expected_updated_at,p_latitude,p_longitude,p_coordinate_source_url,p_identity_source_url,p_source_note,p_confirmed);
$fn$;
revoke all on function public.save_review_venue_coordinates(uuid,uuid,text,text,timestamptz,numeric,numeric,text,text,text,boolean) from public,anon,service_role;
grant execute on function public.save_review_venue_coordinates(uuid,uuid,text,text,timestamptz,numeric,numeric,text,text,text,boolean) to authenticated;
