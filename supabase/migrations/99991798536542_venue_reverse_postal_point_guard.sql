-- Native venue postal drain only. A city-centroid or an audited city snap is
-- not premises-level postal evidence. No historical rows or jobs are changed
-- by this migration. Context and result are restricted to the existing service
-- worker; no private coordinates leave the context RPC.
create or replace function api_private.venue_reverse_postal_context(p_venue_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v public.venues;q public.geo_address_queue;c public.cities;k public.countries;
 snap text; result jsonb; action text; reason text;
begin
 select * into q from public.geo_address_queue where entity_type='venue' and entity_id=p_venue_id;
 if not found then return jsonb_build_object('action','drop','snapshot',null);end if;
 select * into v from public.venues where id=p_venue_id;
 snap:=md5(concat_ws('|',to_jsonb(q)::text,to_jsonb(v)::text));
 if not found or v.duplicate_of_id is not null or nullif(btrim(v.postal_code),'') is not null then
   return jsonb_build_object('action','drop','snapshot',snap);end if;
 if q.attempts>=4 or q.next_attempt_at>now() then return jsonb_build_object('action','not_due','snapshot',snap);end if;
 if v.safety_gated is distinct from false or v.gated_location_private is distinct from false
   or v.category is null or v.category='cruising' or v.closed_at is not null
   or v.review_status is distinct from 'approved' or v.seo_indexable is distinct from true
   or coalesce(public.is_private_host_listing(v.booking_url,v.website),true)
   or coalesce(public.venue_is_safety_gated(v.country_id,v.city_id,v.category,v.sensitivity_flags),true) then
   return jsonb_build_object('action','hold','reason','geography_review_hold','snapshot',snap);end if;
 if v.postal_code is not null then
   return jsonb_build_object('action','hold','reason','venue_postal_value_not_null','snapshot',snap);end if;
 if v.latitude is null or v.longitude is null or v.latitude not between -90 and 90 or v.longitude not between -180 and 180
   or (abs(v.latitude)<.001 and abs(v.longitude)<.001) then
   return jsonb_build_object('action','hold','reason','venue_coordinates_without_precise_evidence','snapshot',snap);end if;
 -- A historical snap receipt matching the CURRENT point is proof it is not a
 -- street pin, even if the linked city centroid has since changed.
 if exists(select 1 from public.venue_coord_fixes f where f.venue_id=v.id and (
     (f.mode='snap_to_city' and f.new_lat=v.latitude and f.new_lng=v.longitude)
     or (f.mode='null_unknown' and f.source='centroid_repair' and f.old_lat=v.latitude and f.old_lng=v.longitude))) then
   return jsonb_build_object('action','hold','reason','city_centroid_not_postal_evidence','snapshot',snap);end if;
 select * into c from public.cities where id=v.city_id and duplicate_of_id is null and shell_status='real'
   and field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only';
 if not found or c.latitude is null or c.longitude is null or c.country_id is null
   or (v.country_id is not null and v.country_id is distinct from c.country_id) then
   return jsonb_build_object('action','hold','reason','venue_coordinates_without_precise_evidence','snapshot',snap);end if;
 select * into k from public.countries where id=c.country_id and duplicate_of_id is null;
 snap:=md5(concat_ws('|',to_jsonb(q)::text,to_jsonb(v)::text,to_jsonb(c)::text,to_jsonb(k)::text));
 if not found or k.code is null or coalesce(public.venue_is_safety_gated(k.id,c.id,v.category,v.sensitivity_flags),true) then
   return jsonb_build_object('action','hold','reason','geography_review_hold','snapshot',snap);end if;
 if v.latitude=c.latitude and v.longitude=c.longitude then
   return jsonb_build_object('action','hold','reason','city_centroid_not_postal_evidence','snapshot',snap);end if;
 -- Require a usable extant premises address, not a city/name placeholder. This
 -- is a conservative quality floor, not a claim that a postcode is official.
 if length(btrim(coalesce(v.address,'')))<6 or lower(btrim(v.address))=lower(btrim(coalesce(v.name,'')))
   or lower(btrim(v.address)) in(lower(btrim(coalesce(v.city,''))),lower(btrim(c.name))) then
   return jsonb_build_object('action','hold','reason','venue_coordinates_without_precise_evidence','snapshot',snap);end if;
 action:=case when q.latitude is distinct from v.latitude or q.longitude is distinct from v.longitude then 'refresh' else 'geocode' end;
 return jsonb_build_object('action',action,'snapshot',snap,'latitude',v.latitude,'longitude',v.longitude,'country_code',k.code);
end;
$fn$;
revoke all on function api_private.venue_reverse_postal_context(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_venue_reverse_postal_context(p_venue_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select api_private.venue_reverse_postal_context(p_venue_id)
$fn$;
revoke all on function public.get_venue_reverse_postal_context(uuid) from public,anon,authenticated;
grant execute on function public.get_venue_reverse_postal_context(uuid) to service_role;

-- Reconcile hold/refresh/drop or write a real provider answer under row locks,
-- binding the same venue, queue, country and city snapshot. A stale answer
-- cannot alter the venue OR accidentally remove a newer queue item. The venue
-- lock also prevents a new foreign-key snap receipt during the guarded write.
create or replace function public.commit_venue_reverse_postal_context(p_venue_id uuid,p_expected_snapshot text,
 p_provider_result boolean,p_postcode text default null,p_state text default null,p_country_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v public.venues;after_row public.venues;q public.geo_address_queue;c public.cities;k public.countries;
 ctx jsonb;act text; postal text:=nullif(btrim(p_postcode),''); state_value text:=nullif(btrim(p_state),'');
 cc text:=nullif(upper(btrim(p_country_code)),''); filled integer:=0;extras integer:=0;
begin
 select * into v from public.venues where id=p_venue_id for update;
 select * into q from public.geo_address_queue where entity_type='venue' and entity_id=p_venue_id for update;
 if not found then return jsonb_build_object('action','changed','filled',0,'extras',0);end if;
 select * into c from public.cities where id=v.city_id for share;
 select * into k from public.countries where id=c.country_id for share;
 ctx:=api_private.venue_reverse_postal_context(p_venue_id);act:=ctx->>'action';
 if p_expected_snapshot is null or p_expected_snapshot is distinct from ctx->>'snapshot' then
   return jsonb_build_object('action','changed','filled',0,'extras',0);end if;
 if not coalesce(p_provider_result,false) then
   if act='drop' then delete from public.geo_address_queue where entity_type='venue' and entity_id=p_venue_id;
   elsif act='refresh' then update public.geo_address_queue set latitude=v.latitude,longitude=v.longitude,next_attempt_at=now(),last_error=null
      where entity_type='venue' and entity_id=p_venue_id;
   elsif act='hold' then update public.geo_address_queue set next_attempt_at=now()+interval '24 hours',last_error=ctx->>'reason'
      where entity_type='venue' and entity_id=p_venue_id;
   end if;
   return jsonb_build_object('action',act,'filled',0,'extras',0);
 end if;
 if act is distinct from 'geocode' then return jsonb_build_object('action','changed','filled',0,'extras',0);end if;
 -- A real empty response may be parked. A result offering a postcode/state
 -- without corroboration of the country (or crossing a border) is not evidence.
 if (cc is null and (postal is not null or state_value is not null)) or (cc is not null and cc is distinct from k.code)
   or length(coalesce(postal,''))>32 or length(coalesce(state_value,''))>200
   or coalesce(postal,'') ~ '[[:cntrl:]]' or coalesce(state_value,'') ~ '[[:cntrl:]]' then
   update public.geo_address_queue set next_attempt_at=now()+interval '24 hours',last_error='reverse_country_or_postal_evidence_conflict'
       where entity_type='venue' and entity_id=p_venue_id;
   return jsonb_build_object('action','hold','filled',0,'extras',0);end if;
 if v.country_id is null and cc=k.code then
   update public.venues set country_id=k.id where id=v.id and country_id is null;
   extras:=extras+1;
 end if;
 if v.state is null and state_value is not null then
   update public.venues set state=state_value where id=v.id and state is null;
   if found then extras:=extras+1;end if;
 end if;
 if postal is not null then
   update public.venues set postal_code=postal where id=v.id and postal_code is null;
   if found then filled:=1;end if;
 end if;
 select * into strict after_row from public.venues where id=v.id;
 if after_row.latitude is distinct from v.latitude or after_row.longitude is distinct from v.longitude
   or after_row.city_id is distinct from v.city_id or after_row.country_id is distinct from coalesce(v.country_id,case when cc=k.code then k.id end)
   or after_row.duplicate_of_id is not null or after_row.safety_gated is distinct from false or after_row.gated_location_private is distinct from false
   or after_row.review_status is distinct from 'approved' or after_row.seo_indexable is distinct from true
   or after_row.category is distinct from v.category or after_row.organization_id is distinct from v.organization_id
   or (postal is not null and (filled<>1 or after_row.postal_code is distinct from postal))
   or (postal is null and after_row.postal_code is distinct from v.postal_code) then
   raise exception 'Venue changed during reverse postal result; no write saved' using errcode='PT409';end if;
 if filled=1 then
   delete from public.geo_address_queue where entity_type='venue' and entity_id=p_venue_id;
   return jsonb_build_object('action','done','filled',filled,'extras',extras);
 end if;
 update public.geo_address_queue set attempts=4,last_error='no_postal_for_coordinates',next_attempt_at=now()
    where entity_type='venue' and entity_id=p_venue_id;
 return jsonb_build_object('action','parked','filled',0,'extras',extras);
end;
$fn$;
revoke all on function public.commit_venue_reverse_postal_context(uuid,text,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.commit_venue_reverse_postal_context(uuid,text,boolean,text,text,text) to service_role;
