begin;
do $repair$
declare v public.venues%rowtype; o public.organizations%rowtype; r public.venues%rowtype; evidence jsonb; clean text;
begin
 select * into v from public.venues where id='700167e2-f1fc-409d-98c8-67b26ba173df' for update;
 select * into o from public.organizations where id='9a963f04-a1b9-47d6-ab18-974375d0e2aa' for update;
 select * into r from public.venues where id='8ffb2157-eb58-4305-a39d-e899cf362d78' for share;
 if v.name is distinct from 'Oasis Sauna Montreal' or v.description is distinct from 'Oasis Sauna Montreal is a sauna in القديسة كاترين, EG.'
   or o.description is distinct from v.description or v.organization_id is distinct from o.id
   or v.country is distinct from 'EG' or v.latitude is distinct from 28.5608128::numeric or v.longitude is distinct from 33.9460832::numeric
   or r.duplicate_of_id is not null or r.country is distinct from 'CA'
   or r.city_id is distinct from 'bc31cd2e-3e5e-44c9-be72-a3a2e89b28d7'::uuid or r.address not like '1390%Sainte-Catherine%'
   or r.latitude is null or r.longitude is null then raise exception 'Oasis source changed or reference invalid'; end if;
 clean:='Oasis Sauna Montreal is a men’s sauna at 1390 Sainte-Catherine East in Montreal, Quebec, Canada.';
 evidence:=jsonb_build_object('source','description_cleanup_source_review','checked_at',now(),
   'source_urls',jsonb_build_array('https://www.villagemontreal.ca/en/commerce/sauna-loasis','https://repertoire.cinema.mcc.gouv.qc.ca/organization/9344-9759-quebec-inc-23577/sauna-oasis-23577/'),
   'coordinate_reference_venue_id',r.id,'note','Government and Village Montreal agree on the street address. Egyptian location was an erroneous Saint Catherine geocode. Coordinates copied from existing same-address Montreal venue; duplicates remain separate pending review.');
 insert into api_private.organisation_description_backups(entity_table,entity_id,source_field,source_hash,original,cleaned,version)
 values('venues',v.id,'description',md5(to_jsonb(v)::text),to_jsonb(v),
   jsonb_build_object('description',clean,'content_language','en','city_id',r.city_id,'country_id',r.country_id,'latitude',r.latitude,'longitude',r.longitude,'evidence',evidence),'2026.11.27.research2'),
 ('organizations',o.id,'description',md5(to_jsonb(o)::text),to_jsonb(o),
   jsonb_build_object('description',clean,'content_language',null,'city_id',r.city_id,'country_id',r.country_id,'latitude',r.latitude,'longitude',r.longitude,'evidence',evidence),'2026.11.27.research2')
 on conflict do nothing;
 update public.venues set description=clean,content_language='en',city='Montreal',city_id=r.city_id,country='CA',country_id=r.country_id,
   state='Quebec',postal_code='H2L 2H6',latitude=r.latitude,longitude=r.longitude,timezone='America/Toronto',needs_attention=true,
   enrichment_status=coalesce(enrichment_status,'{}'::jsonb)||jsonb_build_object('description_location_source_review',evidence),updated_at=now()
   where id=v.id;
 update public.organizations set description=clean,city_id=r.city_id,country_id=r.country_id,state='Quebec',postal_code='H2L 2H6',
   latitude=r.latitude,longitude=r.longitude,timezone='America/Toronto',needs_attention=true,
   field_provenance=coalesce(field_provenance,'{}'::jsonb)||jsonb_build_object('description',evidence,'location_source_review',evidence),updated_at=now()
   where id=o.id;
 insert into public.review_queue(entity_type,entity_id,review_type,status,details)
 select 'venue',v.id,'description_location_duplicate_review','pending',
   evidence||jsonb_build_object('name',v.name,'candidate_venue_id',r.id,'candidate_organization_id',r.organization_id)
 where not exists(select 1 from public.review_queue where entity_id=v.id and review_type='description_location_duplicate_review' and status='pending');
end $repair$;
commit;
