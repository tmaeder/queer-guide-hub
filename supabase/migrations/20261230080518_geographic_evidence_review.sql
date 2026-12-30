-- ES_30030: the whole inner box is inside the Murcia municipality.
-- https://gisco-services.ec.europa.eu/distribution/v2/lau/geojson/LAU_RG_01M_2024_4326.geojson
-- Buenos Aires: exact reviewed addresses and municipal street segment IDs.
-- https://data.buenosaires.gob.ar/dataset/calles/resource/juqdkmgo-302-resource
-- Do not extrapolate from the common placeholder postal code 1089.
create function api_private.verified_venue_region(v public.venues,c public.cities)
returns text language sql stable security invoker set search_path='' as $sql$
  with streets(address,segment) as (values
    ('Gurruchaga 1832 (e/ Costa Rica y Nicaragua) C1414DIL Buenos Aires Buenos Aires F.C. Argentina',6414),
    ('Campana 585 (esq. Morón), Buenos Aires',16223),
    ('Av. Costanera Norte Rafael Obligado 6745, Buenos Aires',28679),
    ('Avenida Paseo Colón 100 (esq. Hipólito Yrigoyen), Buenos Aires',11336),
    ('Av. San Juan 4359 (e/ Av. La Plata y Muñiz), Buenos Aires',16351),
    ('Ciudad de La Paz 2298 (esq. Olazábal), Buenos Aires',2107),
    ('Peru 571, Buenos Aires, Capital Federal District, Argentina',12997),
    ('Av. Federico Lacroze 3455 (esq. Av. Alvarez Thomas) Buenos Aires Buenos Aires F.C. Argentina',4791),
    ('Sinclair 3196 (esq. Juan Francisco Seguí), Buenos Aires',3717),
    ('Combatientes de Malvinas 3881 (esq. Mendoza), Buenos Aires',3902),
    ('Cabrera 4014 Esquina Gascòn C1181 Buenos Aires Autonomous City of Buenos Aires Argentina',8166),
    ('Alsina 940 Buenos Aires Buenos Aires F.C. Argentina',11840),
    ('Gurruchaga 1660 (esq. Santa Rosa), Buenos Aires',6640),
    ('Av. del Libertador 1473 (e/ Av. Pueyrredón y Austria), Buenos Aires',5690),
    ('Av. Callao 501 (esq. Lavalle), Buenos Aires',9909),
    ('Av. Federico Lacroze 3455 (esq. Av. Álvarez Thomas) C1426CQH Buenos Aires Buenos Aires F.C. Argentina',4791),
    ('Jorge Luis Borges 1772 (esq. Costa Rica), Buenos Aires',6328),
    ('Helguera 4102 (esq. Av. Salvador María del Carril), Buenos Aires',7373)
  )
  select case
   when k.code='ES' and c.region_code='ES-MC' and c.name='Murcia'
    and v.state='Valencian Community' and v.latitude between 37.93 and 38.01
    and v.longitude between -1.15 and -1.05 and v.postal_code ~ '^30[0-9]{3}$'
    and (v.city_raw is null or v.city_raw=c.name)
    and (v.latitude<>c.latitude or v.longitude<>c.longitude)
    and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)<8000
    and coalesce(v.address,'') !~* '(Alicante|Valencia|[[:<:]]03[0-9]{3}[[:>:]])'
    then 'GISCO_LAU_2024:ES_30030'
   when k.code='US' and c.region_code='US-AR' and c.name='Rogers' and v.state='Texas'
    and v.address='1103 S 52nd St, Rogers, AR 72758, USA' and v.postal_code='72758'
    and v.postal_code=any(c.postal_codes) and public.haversine_m(v.latitude,v.longitude,c.latitude,c.longitude)<8000
    and exists(select from public.city_region_polygon_lookup('US',extensions.st_setsrid(
      extensions.st_makepoint(v.longitude::float8,v.latitude::float8),4326)) p where p.region_code='US-AR')
    then 'https://www.marriott.com/en-us/hotels/rogal-aloft-rogers-bentonville/overview/'
   when k.code='AR' and c.region_code='AR-C' and c.geonames_id=3435910
    and c.name='Buenos Aires' and v.state='Buenos Aires'
    and v.latitude is null and v.longitude is null and v.postal_code='1089'
    then (select 'CABA_callejero_2026:'||segment from streets
     where address=replace(v.address,chr(10),' '))
  end
  from public.countries k where k.id=c.country_id and v.country_id=k.id and v.city_id=c.id
   and v.city=c.name and c.duplicate_of_id is null and c.shell_status='real'
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and public.resolve_region_code(k.code,c.region_name)=c.region_code
   and v.duplicate_of_id is null and not v.safety_gated and not v.gated_location_private
   and v.category<>'cruising' and v.closed_at is null and v.review_status='approved' and v.seo_indexable
   and api_private.city_link_state_receipt_conflicts(v.id,c.region_code)='[]'::jsonb
   and not exists(select from public.venue_sources s where s.venue_id=v.id and (
     nullif(trim(s.payload#>>'{normalized,location,city}'),'')<>c.name
     or nullif(trim(s.payload#>>'{raw,city}'),'')<>c.name
     or upper(nullif(trim(s.payload#>>'{normalized,location,country_code}'),''))<>k.code
     or upper(nullif(trim(s.payload#>>'{raw,country}'),'')) not in (k.code,case k.code when 'AR' then 'ARGENTINA' when 'US' then 'USA' else 'SPAIN' end)
   ))
$sql$;
revoke all on function api_private.verified_venue_region(public.venues,public.cities) from public,anon,authenticated;

create function api_private.reconcile_verified_venue_regions() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare r record; proof text; changed integer:=0; saved public.venues;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0; end if;
 for r in
  select q.id,q.details,v as venue,c as city
  from public.review_queue q join public.venues v on v.id=q.entity_id join public.cities c on c.id=v.city_id
  where q.status='pending' and q.review_type='city_link_conflict' and q.entity_type='venue'
   and q.resolved_by is null and q.resolved_at is null and q.details->>'restricted'='false'
   and q.details->>'reason'='region conflict' and q.details->>'city_id'=c.id::text
   and q.details->>'linked_region'=c.region_code and c.region_code in ('ES-MC','AR-C','US-AR')
   and not q.details ?| array['member_ids','manual_hold','manual_review_required','force_review','human_reviewed','mapping_source','source_state_conflicts']
   and not exists(select from public.review_queue h where h.entity_id=q.entity_id and h.entity_type='venue'
     and h.review_type=q.review_type and h.status in ('resolved','rejected') and not h.details?'auto_closed'
     and h.details->>'evidence'=q.details->>'evidence')
   and v.updated_at<=transaction_timestamp()
   and q.details->>'evidence'=md5(concat_ws('|',v.city_id,v.country_id,'region conflict',v.state,v.city,
     c.region_code,q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
  order by q.id for update of q,v skip locked for share of c skip locked
 loop
  begin
   perform 1 from public.venue_sources s where s.venue_id=(r.venue).id for share nowait;
   proof:=api_private.verified_venue_region(r.venue,r.city);
   if proof is null then continue; end if;
   update public.venues set state=(r.city).region_name,updated_at=now() where id=(r.venue).id;
   select * into strict saved from public.venues where id=(r.venue).id;
   if saved.state is distinct from (r.city).region_name or
    (saved.city_id,saved.country_id,saved.city,saved.address,saved.latitude,saved.longitude,saved.safety_gated,
     saved.gated_location_private,saved.review_status,saved.seo_indexable) is distinct from
    ((r.venue).city_id,(r.venue).country_id,(r.venue).city,(r.venue).address,(r.venue).latitude,(r.venue).longitude,
     (r.venue).safety_gated,(r.venue).gated_location_private,(r.venue).review_status,(r.venue).seo_indexable)
    then raise exception 'Unexpected venue change'; end if;
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||jsonb_build_object('auto_closed','verified_region_v1','source',proof)
    where id=r.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values('venue',saved.id,'city_link_corrected','resolved',now(),jsonb_build_object('rule','verified_region_v1',
      'source',proof,'review_id',r.id,'evidence',r.details->>'evidence','previous_state',(r.venue).state,
      'state',saved.state,'previous_city_id',saved.city_id,'city_id',saved.city_id));
   changed:=changed+1;
  exception when integrity_constraint_violation or raise_exception or lock_not_available then
    raise log 'Venue region retained for review % (%)',r.id,sqlstate;
  end;
 end loop;
 return changed;
end
$fn$;
revoke all on function api_private.reconcile_verified_venue_regions() from public,anon,authenticated;

-- Reuse the existing daily evidence job and its advisory lock.
do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='return jsonb_build_object(''relinked'',moved,''retained'',retained);';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'City evidence job changed';end if;
 execute replace(src,anchor,'return jsonb_build_object(''relinked'',moved,''retained'',retained,
   ''normalized'',api_private.reconcile_verified_venue_regions());');
end
$patch$;

select api_private.reconcile_verified_venue_regions();
