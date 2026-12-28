-- An existing standalone venue does not need a new organisation in order to
-- correct its location. The normal unified organisation editor intentionally
-- creates that identity on first save. Offer a distinct reviewed location-only
-- operation, initially limited to unlinked, approved, nonprivate single venues
-- with a current distant-city finding and no event/organisation references.
-- No historical backfill, automatic approval or bypass of location triggers.
create or replace function api_private.review_venue_location_current_evidence(p_venue uuid,p_review uuid)
returns text language sql stable set search_path='' as $fn$
 select md5(concat_ws('|',v.city_id,v.country_id,q.details->>'reason',v.state,v.city,c.region_code,
   q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
 from public.venues v join public.cities c on c.id=v.city_id
 join public.review_queue q on q.entity_id=v.id
 where v.id=p_venue and q.id=p_review and q.entity_type='venue' and q.review_type='city_link_conflict'
   and q.status in('pending','open','pending_review','review') and q.details->>'reason'='distant city'
   and q.details->'restricted'='false'::jsonb and q.details->'hard_blocker'='true'::jsonb
   and not(q.details ?| array['member_ids','member_count','mapping_source'])
   and v.duplicate_of_id is null and v.organization_id is null and v.review_status='approved'
   and not v.safety_gated and not v.gated_location_private and v.category is distinct from 'cruising'
   and v.closed_at is null and coalesce(v.closure_status,'unknown') not in('permanently_closed','presumed_closed','demolished')
   and v.country_id=c.country_id and v.latitude between -90 and 90 and v.longitude between -180 and 180
   and (v.latitude<>0 or v.longitude<>0) and c.latitude is not null and c.longitude is not null
   and public.haversine_m(v.latitude::numeric,v.longitude::numeric,c.latitude::numeric,c.longitude::numeric)>30000
   and not exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
   and not exists(select 1 from public.organizations o where o.primary_venue_id=v.id);
$fn$;
revoke all on function api_private.review_venue_location_current_evidence(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function api_private.get_review_venue_location_only_context(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q public.review_queue;v public.venues; evidence text; candidates jsonb;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 select * into q from public.review_queue where id=p_review_id;
 if not found then return null; end if;
 evidence:=api_private.review_venue_location_current_evidence(q.entity_id,p_review_id);
 if evidence is null or evidence is distinct from q.details->>'evidence' then return null; end if;
 select * into strict v from public.venues where id=q.entity_id;
 -- Existing cities only; the distance is an outer guard, not source proof.
 -- No private/precise coordinates are returned or sent to an external service.
 select coalesce(jsonb_agg(to_jsonb(x) order by x.distance_m,x.name,x.id),'[]'::jsonb) into candidates
 from (select c.id,c.name,c.region_name,c.region_code,round(public.haversine_m(v.latitude::numeric,v.longitude::numeric,c.latitude::numeric,c.longitude::numeric)) distance_m
  from public.cities c where c.country_id=v.country_id and c.id<>v.city_id and c.duplicate_of_id is null
   and c.shell_status='real' and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and c.latitude is not null and c.longitude is not null and nullif(trim(c.region_name),'') is not null
   and abs(c.latitude-v.latitude)<.5 and abs(c.longitude-v.longitude)<1
   and public.haversine_m(v.latitude::numeric,v.longitude::numeric,c.latitude::numeric,c.longitude::numeric)<=25000
   and not exists(select 1 from public.cities twin where twin.id<>c.id and twin.country_id=c.country_id
     and twin.duplicate_of_id is null and twin.shell_status='real' and lower(btrim(twin.name))=lower(btrim(c.name))
     and twin.region_code is not distinct from c.region_code)
  order by distance_m,c.name,c.id limit 100) x;
 return jsonb_build_object('venue_id',v.id,'name',v.name,'city',v.city,'state',v.state,'country',v.country,
   'postal_code',v.postal_code,'address',v.address,'updated_at',v.updated_at,'evidence',evidence,
   'address_editable',nullif(trim(v.street),'') is null and nullif(trim(v.house_number),'') is null
      and nullif(trim(v.address_extra),'') is null,'candidates',candidates);
end;
$fn$;
revoke all on function api_private.get_review_venue_location_only_context(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_review_venue_location_only_context(p_review_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.get_review_venue_location_only_context(p_review_id)
$fn$;
revoke all on function public.get_review_venue_location_only_context(uuid) from public,anon;
grant execute on function public.get_review_venue_location_only_context(uuid) to authenticated;

create or replace function api_private.save_review_venue_location_only(p_review_id uuid,p_expected_evidence text,p_expected_updated_at timestamptz,
 p_city_id uuid,p_postal_code text,p_address text,p_source_url text,p_source_note text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q public.review_queue;v public.venues;after_row public.venues;target public.cities; expected text; cc text;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 if p_confirmed is distinct from true or nullif(trim(p_source_url),'') is null
   or p_source_url !~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$' or length(p_source_url)>2048
   or length(trim(coalesce(p_source_note,'')))<20 or length(p_source_note)>2000 then
  raise exception 'Confirm this exact venue and provide its verified source URL and location evidence'; end if;
 if nullif(trim(p_postal_code),'') is null or length(trim(p_postal_code))>16 or p_postal_code ~ '[[:cntrl:]]'
   or nullif(trim(p_address),'') is null or length(trim(p_address))>1000 then
  raise exception 'Enter a source-backed street address and postal code'; end if;
 select * into q from public.review_queue where id=p_review_id for update;
 if not found or q.entity_type<>'venue' then raise exception 'Review changed or unavailable' using errcode='PT409'; end if;
 -- The venue row lock also blocks new FK references while correcting its city.
 select * into v from public.venues where id=q.entity_id for update;
 if not found or p_expected_updated_at is null or v.updated_at is distinct from p_expected_updated_at then
  raise exception 'Venue changed. Reload before saving.' using errcode='PT409'; end if;
 expected:=api_private.review_venue_location_current_evidence(v.id,q.id);
 if expected is null or expected is distinct from p_expected_evidence or expected is distinct from q.details->>'evidence' then
  raise exception 'Review evidence changed or a linked/private location needs separate review' using errcode='PT409'; end if;
 select * into target from public.cities where id=p_city_id for share;
 if not found or target.id=v.city_id or target.country_id is distinct from v.country_id
  or target.duplicate_of_id is not null or target.shell_status is distinct from 'real'
  or target.field_provenance#>>'{city_place_audit,status}'='reference_only'
  or nullif(trim(target.region_name),'') is null or target.latitude is null or target.longitude is null
  or public.haversine_m(v.latitude::numeric,v.longitude::numeric,target.latitude::numeric,target.longitude::numeric)>25000
  or exists(select 1 from public.cities twin where twin.id<>target.id and twin.country_id=target.country_id
     and twin.duplicate_of_id is null and twin.shell_status='real' and lower(btrim(twin.name))=lower(btrim(target.name))
     and twin.region_code is not distinct from target.region_code) then
  raise exception 'Choose the verified existing settlement in the same country, near the recorded point'; end if;
 select code into strict cc from public.countries where id=v.country_id;
 if cc='DE' and trim(p_postal_code) !~ '^[0-9]{5}$' then raise exception 'Enter a five-digit German postal code'; end if;
 if trim(p_address) is distinct from v.address and (nullif(trim(v.street),'') is not null
  or nullif(trim(v.house_number),'') is not null or nullif(trim(v.address_extra),'') is not null) then
  raise exception 'This location has structured address parts. Use the dedicated address editor.'; end if;
 -- All native country, geo, address, identity and privacy triggers remain active.
 update public.venues set city_id=target.id,city=target.name,state=target.region_name,
   postal_code=trim(p_postal_code),address=trim(p_address),updated_at=now()
 where id=v.id returning * into after_row;
 if after_row.id is distinct from v.id or after_row.city_id is distinct from target.id
  or after_row.city is distinct from target.name or after_row.state is distinct from target.region_name
  or after_row.postal_code is distinct from trim(p_postal_code) or after_row.address is distinct from trim(p_address)
  or after_row.country_id is distinct from v.country_id or after_row.latitude is distinct from v.latitude
  or after_row.longitude is distinct from v.longitude or after_row.organization_id is not null
  or after_row.review_status is distinct from v.review_status or after_row.seo_indexable is distinct from v.seo_indexable
  or after_row.verified is distinct from v.verified or after_row.is_featured is distinct from v.is_featured
  or after_row.safety_gated is distinct from v.safety_gated
  or after_row.gated_location_private is distinct from v.gated_location_private or after_row.duplicate_of_id is distinct from v.duplicate_of_id
  or after_row.name is distinct from v.name or after_row.slug is distinct from v.slug
  or after_row.data_source is distinct from v.data_source or after_row.external_id is distinct from v.external_id
  or after_row.closed_at is distinct from v.closed_at or after_row.closure_status is distinct from v.closure_status
  or exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
  or exists(select 1 from public.organizations o where o.primary_venue_id=v.id) then
  raise exception 'Location changed unexpectedly; no correction was saved' using errcode='PT409'; end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('venue',v.id,'review_venue_location_only:v1',jsonb_build_object('city_id',v.city_id,'city',v.city,'state',v.state,'postal_code',v.postal_code,'address',v.address,'organization_id',v.organization_id),
  jsonb_build_object('city_id',after_row.city_id,'city',after_row.city,'state',after_row.state,'postal_code',after_row.postal_code,'address',after_row.address,
   'organization_id',after_row.organization_id,'review_id',q.id,'review_evidence',expected,'reviewer',auth.uid(),
   'source_url',p_source_url,'source_note',p_source_note));
 -- No queue decision. Normal reconciliation detects the changed location.
 return jsonb_build_object('venue_id',after_row.id,'city_id',after_row.city_id,'city',after_row.city,
   'postal_code',after_row.postal_code,'address',after_row.address,'updated_at',after_row.updated_at);
end;
$fn$;
revoke all on function api_private.save_review_venue_location_only(uuid,text,timestamptz,uuid,text,text,text,text,boolean) from public,anon,authenticated,service_role;
create or replace function public.save_review_venue_location_only(p_review_id uuid,p_expected_evidence text,p_expected_updated_at timestamptz,
 p_city_id uuid,p_postal_code text,p_address text,p_source_url text,p_source_note text,p_confirmed boolean)
returns jsonb language sql security definer set search_path='' as $fn$
 select api_private.save_review_venue_location_only(p_review_id,p_expected_evidence,p_expected_updated_at,p_city_id,p_postal_code,p_address,p_source_url,p_source_note,p_confirmed)
$fn$;
revoke all on function public.save_review_venue_location_only(uuid,text,timestamptz,uuid,text,text,text,text,boolean) from public,anon;
grant execute on function public.save_review_venue_location_only(uuid,text,timestamptz,uuid,text,text,text,text,boolean) to authenticated;

-- Separate same-city address/postcode route for a standalone venue whose city
-- has already been corrected (e.g. by the source-receipt relinker). Never pass
-- a made-up review ID, change a city/region, or decide a review from this route.
create or replace function api_private.venue_address_only_eligible(p_venue_id uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists(select 1 from public.venues v join public.cities c on c.id=v.city_id
  where v.id=p_venue_id and v.organization_id is null and v.duplicate_of_id is null
   and v.review_status='approved' and not v.safety_gated and not v.gated_location_private
   and v.category is distinct from 'cruising' and v.closed_at is null
   and coalesce(v.closure_status,'unknown') not in('permanently_closed','presumed_closed','demolished')
   and v.country_id=c.country_id and c.duplicate_of_id is null and c.shell_status='real'
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and lower(trim(v.city))=lower(trim(c.name))
   and lower(trim(v.state))=lower(trim(c.region_name)) and v.latitude between -90 and 90 and v.longitude between -180 and 180
   and (v.latitude<>0 or v.longitude<>0) and c.latitude is not null and c.longitude is not null
   and public.haversine_m(v.latitude::numeric,v.longitude::numeric,c.latitude::numeric,c.longitude::numeric)<=25000
   and not exists(select 1 from public.review_queue q where q.entity_type='venue' and q.entity_id=v.id
     and q.review_type='city_link_conflict' and q.status in('pending','open','pending_review','review'))
   and not exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
   and not exists(select 1 from public.organizations o where o.primary_venue_id=v.id));
$fn$;
revoke all on function api_private.venue_address_only_eligible(uuid) from public,anon,authenticated,service_role;
create or replace function api_private.get_venue_address_only_context(p_venue_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v public.venues;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 if not api_private.venue_address_only_eligible(p_venue_id) then return null; end if;
 select * into strict v from public.venues where id=p_venue_id;
 return jsonb_build_object('venue_id',v.id,'name',v.name,'city',v.city,'state',v.state,'country',v.country,
   'postal_code',v.postal_code,'address',v.address,'updated_at',v.updated_at,
   'address_editable',nullif(trim(v.street),'') is null and nullif(trim(v.house_number),'') is null
       and nullif(trim(v.address_extra),'') is null,'candidates','[]'::jsonb);
end;
$fn$;
revoke all on function api_private.get_venue_address_only_context(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_venue_address_only_context(p_venue_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.get_venue_address_only_context(p_venue_id)
$fn$;
revoke all on function public.get_venue_address_only_context(uuid) from public,anon;
grant execute on function public.get_venue_address_only_context(uuid) to authenticated;

create or replace function api_private.save_venue_address_only(p_venue_id uuid,p_expected_updated_at timestamptz,
 p_postal_code text,p_address text,p_source_url text,p_source_note text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v public.venues;after_row public.venues; cc text;
begin
 if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
  raise exception 'Admin account required' using errcode='42501'; end if;
 if p_confirmed is distinct from true or nullif(trim(p_source_url),'') is null
   or p_source_url !~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$' or length(p_source_url)>2048
   or length(trim(coalesce(p_source_note,'')))<20 or length(p_source_note)>2000 then
  raise exception 'Confirm this exact venue and provide its verified source URL and location evidence'; end if;
 if nullif(trim(p_postal_code),'') is null or length(trim(p_postal_code))>16 or p_postal_code ~ '[[:cntrl:]]'
   or nullif(trim(p_address),'') is null or length(trim(p_address))>1000 then
  raise exception 'Enter a source-backed street address and postal code'; end if;
 select * into v from public.venues where id=p_venue_id for update;
 if not found or p_expected_updated_at is null or v.updated_at is distinct from p_expected_updated_at
   or not api_private.venue_address_only_eligible(p_venue_id) then
  raise exception 'Venue changed or requires separate review. Reload before saving.' using errcode='PT409'; end if;
 select code into strict cc from public.countries where id=v.country_id;
 if cc='DE' and trim(p_postal_code) !~ '^[0-9]{5}$' then raise exception 'Enter a five-digit German postal code'; end if;
 if trim(p_address) is distinct from v.address and (nullif(trim(v.street),'') is not null
  or nullif(trim(v.house_number),'') is not null or nullif(trim(v.address_extra),'') is not null) then
  raise exception 'This location has structured address parts. Use the dedicated address editor.'; end if;
 update public.venues set postal_code=trim(p_postal_code),address=trim(p_address),updated_at=now()
 where id=v.id returning * into after_row;
 if after_row.id is distinct from v.id or after_row.city_id is distinct from v.city_id
  or after_row.city is distinct from v.city or after_row.state is distinct from v.state
  or after_row.postal_code is distinct from trim(p_postal_code) or after_row.address is distinct from trim(p_address)
  or after_row.country_id is distinct from v.country_id or after_row.latitude is distinct from v.latitude
  or after_row.longitude is distinct from v.longitude or after_row.organization_id is not null
  or after_row.review_status is distinct from v.review_status or after_row.seo_indexable is distinct from v.seo_indexable
  or after_row.verified is distinct from v.verified or after_row.is_featured is distinct from v.is_featured
  or after_row.safety_gated is distinct from v.safety_gated or after_row.gated_location_private is distinct from v.gated_location_private
  or after_row.duplicate_of_id is distinct from v.duplicate_of_id or after_row.name is distinct from v.name or after_row.slug is distinct from v.slug
  or after_row.data_source is distinct from v.data_source or after_row.external_id is distinct from v.external_id
  or after_row.closed_at is distinct from v.closed_at or after_row.closure_status is distinct from v.closure_status
  or not api_private.venue_address_only_eligible(v.id) then
  raise exception 'Address changed unexpectedly; no correction was saved' using errcode='PT409'; end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('venue',v.id,'venue_address_only:v1',jsonb_build_object('city_id',v.city_id,'postal_code',v.postal_code,'address',v.address,'organization_id',v.organization_id),
  jsonb_build_object('city_id',after_row.city_id,'postal_code',after_row.postal_code,'address',after_row.address,'organization_id',after_row.organization_id,
   'reviewer',auth.uid(),'source_url',p_source_url,'source_note',p_source_note));
 return jsonb_build_object('venue_id',after_row.id,'city_id',after_row.city_id,'city',after_row.city,
   'postal_code',after_row.postal_code,'address',after_row.address,'updated_at',after_row.updated_at);
end;
$fn$;
revoke all on function api_private.save_venue_address_only(uuid,timestamptz,text,text,text,text,boolean) from public,anon,authenticated,service_role;
create or replace function public.save_venue_address_only(p_venue_id uuid,p_expected_updated_at timestamptz,
 p_postal_code text,p_address text,p_source_url text,p_source_note text,p_confirmed boolean)
returns jsonb language sql security definer set search_path='' as $fn$
 select api_private.save_venue_address_only(p_venue_id,p_expected_updated_at,p_postal_code,p_address,p_source_url,p_source_note,p_confirmed)
$fn$;
revoke all on function public.save_venue_address_only(uuid,timestamptz,text,text,text,text,boolean) from public,anon;
grant execute on function public.save_venue_address_only(uuid,timestamptz,text,text,text,text,boolean) to authenticated;
