-- Additive guarded review action; no data mutation on migration.
-- Initial scope: three public venues with independently verified CABA operator
-- addresses. This corrects only the ambiguous state label, not any postal code.
-- Keep the distant-city and same-city address-only guards unchanged.
create or replace function api_private.caba_region_review_scope(p_review uuid)
returns table (case_id uuid,venue_id uuid, receipt_id uuid, source_hash text, venue_name text, current_address text, source_entity text, official_url text)
language sql immutable set search_path='' as $fn$
 select r.case_id,r.venue_id,r.receipt_id,r.source_hash,r.venue_name,r.current_address,r.source_entity,r.official_url
 from (values
  ('f4c27d17-5b35-4bc3-88a2-24ce9e9bef29'::uuid,'6436b021-9f92-4364-d1e1-bf1901cee7a8'::uuid,'4283d2cc-b34b-4219-bf14-d6b0f58660b2'::uuid,'d32dcb2e-3fe0-4dff-9705-947ba5f996f5'::uuid,'e689415ec06736d8b6593f37c4cfdfaec5c1082debcd896489a240e00d0eae8c','Freddo','Guido 2000 (esq. Junín), Buenos Aires','unknown:freddo:','https://ar.freddo.com/store/guido/'),
  ('e1781780-97d9-4c9a-97a3-cc9ad1513987'::uuid,'160b9ee4-e5be-dd17-8573-c7cfb0abfb46'::uuid,'61c7be34-9978-4cbf-a607-cf9d2d1e9c4a'::uuid,'3438c18a-9a3e-4f38-974c-41febe4b6576'::uuid,'7e52d08d80fbb868ea2cd17c1b13eb09310496a617dd6bdfa223a08d213493f9','Nueva Casa Japonesa','Humberto Primo 2357 (esq. Matheu), Buenos Aires','unknown:nueva-casa-japonesa:','https://nuevacasajaponesa.mitiendanube.com/contacto/'),
  ('79f53871-8aac-4232-abd1-efb6b6e0d12d'::uuid,'d18fba46-1c1a-a5c4-f653-b7d2aaec0c8d'::uuid,'d4626253-b7b5-4488-a062-8114c7e5b360'::uuid,'10ddcfe8-41e8-4b6e-90d2-43a486f5d0ac'::uuid,'3a8b7a95e0a9572498bc05e9ff4a2355703078d30fa24baffd52a33877a3f5e6','Hasta Trilce','Maza 177 (Hipolito Yrigoyen), Buenos Aires','unknown:hasta-trilce:','https://hastatrilce.com.ar/institucional/')
 ) r(review_id,case_id,venue_id,receipt_id,source_hash,venue_name,current_address,source_entity,official_url)
 where r.review_id=p_review;
$fn$;
revoke all on function api_private.caba_region_review_scope(uuid) from public,anon,authenticated,service_role;

-- Context is restricted to exact native review, established public identity,
-- immutable source receipt and canonical AR-C settlement. No raw source payload
-- leaves the server. Full-row digest catches inline edits without updated_at.
create or replace function api_private.caba_region_review_context(p_review uuid)
returns jsonb language sql stable set search_path='' as $fn$
 select jsonb_build_object(
   'venue_id',v.id,'name',v.name,'city',v.city,'state',v.state,'next_state',c.region_name,
   'address',v.address,'postal_code',v.postal_code,'official_url',x.official_url,
   'fingerprint',md5(jsonb_build_array(to_jsonb(a),to_jsonb(q),to_jsonb(v),to_jsonb(c),to_jsonb(k),to_jsonb(s))::text))
 from api_private.caba_region_review_scope(p_review) x
 join public.admin_review_cases a on a.id=x.case_id
 join public.review_queue q on q.id=p_review and q.entity_id=x.venue_id
 join public.venues v on v.id=x.venue_id
 join public.cities c on c.id=v.city_id
 join public.countries k on k.id=v.country_id
 join public.venue_sources s on s.id=x.receipt_id and s.venue_id=v.id
 where a.active and a.stage='ready' and a.family='record' and a.required_role='admin'
   and a.review_member_count=1 and a.review_queue_type='general-review'
   and jsonb_array_length(a.members)=1 and a.members#>>'{0,id}'=q.id::text
   and a.members#>>'{0,entity_id}'=v.id::text and a.members#>>'{0,queue_type}'='general-review'
   and q.entity_type='venue' and q.review_type='city_link_conflict'
   and q.status='pending' and q.details->>'reason'='region conflict'
   and q.details->>'expected_region'='AR-B'
   and q.details->'restricted'='false'::jsonb and q.details->'hard_blocker'='true'::jsonb
   and not(q.details ?| array['member_ids','member_count','mapping_source'])
   and q.details->>'evidence'=md5(concat_ws('|',v.city_id,v.country_id,q.details->>'reason',v.state,v.city,c.region_code,
     q.details->>'expected_region',v.latitude::float8,v.longitude::float8,v.safety_gated))
   and v.name=x.venue_name and v.address=x.current_address and v.postal_code='1089'
   and v.data_source='unknown' and v.external_id=x.source_entity
   and v.state='Buenos Aires' and v.city='Buenos Aires' and v.country='AR'
   and v.latitude is null and v.longitude is null
   and v.city_id='43a4c403-3b16-4356-856a-9f9c0d3eaced'::uuid
   and v.country_id='41333f33-91c3-4e82-b9c7-29d0a7a20e61'::uuid
   and c.country_id=v.country_id and k.code='AR' and c.name=v.city
   and c.region_name='Autonomous City of Buenos Aires' and c.region_code='AR-C'
   and public.resolve_region_code(k.code,c.region_name)='AR-C'
   and public.resolve_region_code(k.code,v.state)='AR-B'
   and c.duplicate_of_id is null and c.shell_status='real'
   and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
   and not exists(select 1 from public.cities twin where twin.id<>c.id and twin.country_id=c.country_id
     and twin.duplicate_of_id is null and twin.shell_status='real'
     and lower(btrim(twin.name))=lower(btrim(c.name)) and twin.region_code is not distinct from c.region_code)
   and v.category='other' and (v.sensitivity_flags is null or v.sensitivity_flags in ('[]'::jsonb,'{}'::jsonb))
   and v.organization_id is null and v.duplicate_of_id is null and v.review_status='approved'
   and not v.safety_gated and not v.gated_location_private and not v.seo_indexable
   and public.is_private_host_listing(v.booking_url,v.website) is false
   and v.closed_at is null and coalesce(v.closure_status,'unknown') not in('permanently_closed','presumed_closed','demolished')
   and s.source_slug='unknown' and s.source_entity_id=x.source_entity and s.payload_hash=x.source_hash
   and (select count(*) from public.venue_sources s2 where s2.venue_id=v.id)=1
   and api_private.city_link_state_receipt_conflicts(v.id,'AR-C')='[]'::jsonb
   and not exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
   and not exists(select 1 from public.organizations o where o.primary_venue_id=v.id);
$fn$;
revoke all on function api_private.caba_region_review_context(uuid) from public,anon,authenticated,service_role;

create or replace function public.get_caba_region_review_context(p_review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or public.has_role_jwt('admin'::public.app_role) is not true then
  raise exception 'Admin account required' using errcode='42501'; end if;
 return api_private.caba_region_review_context(p_review_id);
end;
$fn$;
revoke all on function public.get_caba_region_review_context(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_caba_region_review_context(uuid) to authenticated;

create or replace function public.save_caba_region_review(p_review_id uuid,p_expected_fingerprint text,
 p_source_url text,p_source_note text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare x record;a public.admin_review_cases;q public.review_queue;v public.venues;c public.cities;k public.countries;s public.venue_sources;
 after_row public.venues; current_context jsonb;
begin
 if auth.uid() is null or public.has_role_jwt('admin'::public.app_role) is not true then
  raise exception 'Admin account required' using errcode='42501'; end if;
 select * into x from api_private.caba_region_review_scope(p_review_id);
 if not found or p_confirmed is distinct from true or p_source_url is distinct from x.official_url
   or length(btrim(coalesce(p_source_note,'')))<20 or length(p_source_note)>2000 then
  raise exception 'Confirm this exact venue with the verified official source and locality evidence'; end if;
 -- Same lock order as existing review correction, but never wait for a competing
 -- source writer or review decision while holding another record lock.
 select * into a from public.admin_review_cases where id=x.case_id for update nowait;
 if not found or not a.active then raise exception 'Review changed. Reload before saving.' using errcode='PT409'; end if;
 select * into q from public.review_queue where id=p_review_id for update nowait;
 if not found or q.entity_id is distinct from x.venue_id then
  raise exception 'Review changed. Reload before saving.' using errcode='PT409'; end if;
 select * into v from public.venues where id=x.venue_id for update nowait;
 if not found then raise exception 'Venue changed. Reload before saving.' using errcode='PT409'; end if;
 select * into c from public.cities where id=v.city_id for share nowait;
 if not found then raise exception 'City changed. Reload before saving.' using errcode='PT409'; end if;
 select * into k from public.countries where id=v.country_id for share nowait;
 if not found then raise exception 'Country changed. Reload before saving.' using errcode='PT409'; end if;
 select * into s from public.venue_sources where id=x.receipt_id and venue_id=v.id for share nowait;
 if not found then raise exception 'Source changed. Reload before saving.' using errcode='PT409'; end if;
 current_context:=api_private.caba_region_review_context(p_review_id);
 if current_context is null or p_expected_fingerprint is distinct from current_context->>'fingerprint' then
  raise exception 'Review evidence changed or is ineligible. Reload before saving.' using errcode='PT409'; end if;
 update public.venues set state=c.region_name,updated_at=now() where id=v.id;
 -- Re-read after all AFTER triggers, not just UPDATE RETURNING (before-trigger row).
 select * into after_row from public.venues where id=v.id;
 if not found then raise exception 'Venue changed unexpectedly; no correction was saved' using errcode='PT409'; end if;
 -- All triggers remain enabled; if any other field changes (including postcode,
 -- coordinates, visibility, tags or identity) or review/source changes, roll back.
 if after_row.state is distinct from c.region_name
   or (to_jsonb(after_row)-array['state','updated_at']) is distinct from (to_jsonb(v)-array['state','updated_at'])
   or (select to_jsonb(z) from public.admin_review_cases z where z.id=a.id) is distinct from to_jsonb(a)
   or (select to_jsonb(z) from public.review_queue z where z.id=q.id) is distinct from to_jsonb(q)
   or (select to_jsonb(z) from public.venue_sources z where z.id=s.id) is distinct from to_jsonb(s)
   or (select count(*) from public.venue_sources z where z.venue_id=v.id)<>1
   or exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
   or exists(select 1 from public.organizations o where o.primary_venue_id=v.id) then
  raise exception 'State changed unexpectedly; no correction was saved' using errcode='PT409'; end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('venue',v.id,'review_caba_region_only:v1',jsonb_build_object('state',v.state,'city_id',v.city_id),
   jsonb_build_object('state',after_row.state,'city_id',after_row.city_id,'review_id',q.id,
    'case_id',a.id,'review_evidence',q.details->>'evidence','fingerprint',p_expected_fingerprint,
    'receipt_id',s.id,'receipt_hash',s.payload_hash,'reviewer',auth.uid(),
    'source_url',p_source_url,'source_note',btrim(p_source_note)));
 -- Deliberately no review decision or publication change; normal reconciliation
 -- reevaluates this corrected regional label and any independent blockers.
 return jsonb_build_object('venue_id',v.id,'state',after_row.state);
exception when lock_not_available then
 raise exception 'Record is busy. Reload before saving.' using errcode='PT409';
end;
$fn$;
revoke all on function public.save_caba_region_review(uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_caba_region_review(uuid,text,text,text,boolean) to authenticated;
