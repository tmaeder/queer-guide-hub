-- The same city and province label resolves to AR-B. Accept only checked
-- CABA street segments and intact venue links. A postal code alone is insufficient.
-- https://data.buenosaires.gob.ar/dataset/calles/resource/juqdkmgo-302-resource
create function api_private.reconcile_caba_streets() returns integer
language plpgsql security invoker set search_path='' as $fn$
declare
 q public.review_queue; c public.cities; v public.venues; o public.organizations;
 before_row jsonb; after_row jsonb; segment int; changed int:=0; label text; gated boolean;
begin
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then return 0;end if;
 for q in select a.* from public.review_queue a
  where a.review_type='city_link_conflict' and a.status='pending' and a.entity_type in ('venue','organization')
   and a.resolved_at is null and a.resolved_by is null and a.details->>'reason'='region conflict'
   and a.details->>'restricted'='false' and a.details->>'linked_region'='AR-C' and a.details->>'expected_region'='AR-B'
   and not a.details ?| array['member_ids','member_count','mapping_source','manual_hold','manual_review_required',
     'force_review','human_reviewed','source_state_conflicts']
   and not exists(select from public.review_queue h where h.entity_id=a.entity_id and h.entity_type=a.entity_type
    and h.review_type=a.review_type and h.status in ('resolved','rejected') and not h.details?'auto_closed'
    and h.details->>'evidence'=a.details->>'evidence')
  order by a.id for update skip locked
 loop
  begin
   select t.* into strict c from public.cities t join public.countries k on t.country_id=k.id
    where t.id=(q.details->>'city_id')::uuid and t.geonames_id=3435910 and k.code='AR'
     and t.region_code='AR-C' and t.name='Buenos Aires' and public.resolve_region_code('AR',t.region_name)='AR-C'
     and t.duplicate_of_id is null and t.shell_status='real' for share of t nowait;
   if q.entity_type='venue' then
    select * into strict v from public.venues where id=q.entity_id and city_id=c.id and country_id=c.country_id
     and city=c.name and state=c.name and review_status='approved' and duplicate_of_id is null
     and not safety_gated and not gated_location_private and category<>'cruising'
     and postal_code='1089' and updated_at<=transaction_timestamp() for update nowait;
    before_row:=to_jsonb(v); label:=v.city; gated:=v.safety_gated;
   else
    select * into strict o from public.organizations where id=q.entity_id and city_id=c.id and country_id=c.country_id
     and city_raw=c.name and state=c.name and status='active' and duplicate_of_id is null
     and not safety_gated and not gated_location_private and updated_at<=transaction_timestamp() for update nowait;
    select * into strict v from public.venues where id=o.primary_venue_id and city_id=c.id and country_id=c.country_id
     and state=c.region_name and review_status='approved' and duplicate_of_id is null and closed_at is null
     and not safety_gated and not gated_location_private and category<>'cruising'
     and public.haversine_m(o.latitude::numeric,o.longitude::numeric,latitude,longitude)<500 for share nowait;
    before_row:=to_jsonb(o); label:=o.city_raw; gated:=o.safety_gated;
   end if;
   if q.details->>'evidence' is distinct from md5(concat_ws('|',c.id,c.country_id,'region conflict',c.name,
     label,c.region_code,'AR-B',(before_row->>'latitude')::float8,(before_row->>'longitude')::float8,gated)) then continue;end if;
   select d.seg into strict segment from (values
    ('organization','1120 Defensa, Buenos Aires, Capital Federal District, Argentina',14910,-34.6270114,-58.3705803),
    ('organization','Av. Pueyrredón 1180, Recoleta',8435,-34.5973434,-58.4033219),
    ('organization','Balcarce 869 (esq. Dr. José Modesto Giuffra) 1064 Buenos Aires Buenos Aires F.C. Argentina',14010,-34.6180587,-58.3702102),
    ('organization','Av. Cnel. Niceto Vega 5510, Buenos Aires',6240,-34.58728409,-58.43874359),
    ('venue','25 de Mayo 574 (esq. Tucumán), Buenos Aires',9567,null,null),
    ('venue','Armenia 1744 (e/ Costa Rica y El Salvador) C1414DKL Buenos Aires Buenos Aires F.C. Argentina',6733,null,null),
    ('venue','Arribeños 2393 (esquina Blanco Encalada), Buenos Aires',1555,null,null),
    ('venue','Arroyo 872 (esq. Suipacha), Buenos Aires',7198,null,null),
    ('venue','Av. Callao 1299 (esq. Juncal), Buenos Aires',7855,null,null),
    ('venue','Av. Rivadavia 437 (esq. San Martín), Buenos Aires',11120,null,null),
    ('venue','Av. Segurola 1410 (esq. Camarones), Buenos Aires',15249,null,null),
    ('venue','Avenida Leandro N. Alem 1193 (esq. San Martín), Buenos Aires',30393,null,null),
    ('venue','Balcarce 50 (e/ Av. Rivadavia e Hipólito Yrigoyen), Buenos Aires',11339,null,null),
    ('venue','Brandsen 810 (esq. Gral. José Garibaldi), Buenos Aires',19149,null,null),
    ('venue','Calle Peru 571, Buenos Aires, Capital Federal District, Argentina',12997,null,null),
    ('venue','Cavia 2985 (esq. Castex), Buenos Aires',4366,null,null),
    ('venue','Chile 592 (esq. Perú), Buenos Aires',13353,null,null),
    ('venue','Coronel Ramón Lorenzo Falcón 2201 (esq. Bonorino), Buenos Aires',17105,null,null),
    ('venue','Guevara 421 (e/ Av. Jorge Newbery y Maure), Buenos Aires',6159,null,null),
    ('venue','Guido 2000 (esq. Junín), Buenos Aires',6681,null,null),
    ('venue','Humberto Primo 2357 (esq. Matheu), Buenos Aires',14976,null,null),
    ('venue','Lavalle 3499 (esq. Billinghurst), Buenos Aires',9354,null,null),
    ('venue','Marcelo T. de Alvear 789 (e/ Esmeralda y Maipú), Buenos Aires',8177,null,null),
    ('venue','Maza 177 (Hipolito Yrigoyen), Buenos Aires',12600,null,null),
    ('venue','San Luis 2999 (esq. Jean Jaurès), Buenos Aires',8934,null,null),
    ('venue','Thames 1653 (esq. Santa Rosa), Buenos Aires',6311,null,null),
    ('venue','Virrey del Pino 2551 (e/ Amenábar y Ciudad de La Paz), Buenos Aires',2826,null,null),
    ('venue','Bahía Blanca 4073, Buenos Aires',8914,-34.5990475,-58.5110532),
    ('organization','C/. Viamonte 2168',9339,-34.6010596,-58.3981096),
    ('organization','Av. Cordoba 543',8719,-34.5986442,-58.3747088),
    ('organization','Av. Córdoba 3271',8544,-34.5978239,-58.4128046),
    ('organization','Av. Tristán Achával Rodríguez 1550, Puerto Madero, Buenos Aires',30374,-34.6135,-58.354),
    ('organization','Av. Juan Bautista Justo 1599',5960,-34.5858188,-58.4356869)
   ) d(kind,street,seg,lat,lng)
   where d.kind=q.entity_type and d.street=replace(before_row->>'address',chr(10),' ')
    and d.lat is not distinct from (before_row->>'latitude')::numeric
    and d.lng is not distinct from (before_row->>'longitude')::numeric;
   perform 1 from public.venue_sources s where s.venue_id=v.id for share nowait;
   if api_private.city_link_state_receipt_conflicts(v.id,c.region_code)<>'[]'::jsonb or exists(
    select from public.venue_sources s where s.venue_id=v.id and (
     nullif(trim(s.payload#>>'{normalized,location,city}'),'')<>c.name
     or nullif(trim(s.payload#>>'{raw,city}'),'')<>c.name
     or upper(nullif(trim(s.payload#>>'{normalized,location,country_code}'),''))<>'AR'
     or upper(nullif(trim(s.payload#>>'{raw,country}'),'')) not in ('AR','ARGENTINA')))
    then continue;end if;
   if q.entity_type='venue' then
    update public.venues set state=c.region_name,updated_at=now() where id=v.id;
    select to_jsonb(t) into strict after_row from public.venues t where t.id=v.id;
   else
    update public.organizations set state=c.region_name,updated_at=now() where id=o.id;
    select to_jsonb(t) into strict after_row from public.organizations t where t.id=o.id;
   end if;
   if after_row->>'state' is distinct from c.region_name or exists(
    select from unnest(array['city_id','country_id','city','city_raw','latitude','longitude','address','postal_code',
      'safety_gated','gated_location_private','status','review_status','seo_indexable','closed_at','duplicate_of_id',
      'primary_venue_id']) f where before_row->f is distinct from after_row->f)
    then raise exception 'Unexpected record change';end if;
   insert into public.review_queue(entity_type,entity_id,review_type,status,resolved_at,details)
    values(q.entity_type,q.entity_id,'city_link_corrected','resolved',now(),jsonb_build_object('rule','caba_street_v1',
     'review_id',q.id,'evidence',q.details->>'evidence','segment',segment,'previous_state',c.name,
     'state',c.region_name,'previous_city_id',c.id,'city_id',c.id));
   update public.review_queue set status='resolved',resolved_at=now(),
    details=details||jsonb_build_object('auto_closed','caba_street_v1','segment',segment)
    where id=q.id and status='pending';
   if not found then raise exception 'Review changed';end if;
   changed:=changed+1;
  exception when no_data_found or too_many_rows or lock_not_available or integrity_constraint_violation or raise_exception then
   continue;
  end;
 end loop;
 return changed;
end
$fn$;
revoke all on function api_private.reconcile_caba_streets() from public,anon,authenticated;

do $patch$
declare src text:=pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure);
 anchor text:='api_private.reconcile_verified_venue_regions()';
begin
 if array_length(string_to_array(src,anchor),1)<>2 then raise exception 'Evidence workflow changed';end if;
 execute replace(src,anchor,anchor||'+api_private.reconcile_caba_streets()');
end
$patch$;

