-- Retired directory copies cannot supply a canonical organization's location.
begin;
set local lock_timeout='5s';
create or replace function public.sync_entity_location_to_organization()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='venues' then
  if new.review_status='archived' or new.enrichment_status#>>'{nonvenue_candidate,status}'='confirmed' then
   return null;
  end if;
 end if;
 if new.organization_id is null or new.duplicate_of_id is not null then return null; end if;
 update public.organizations o set
   address=coalesce(nullif(btrim(o.address),''),nullif(btrim(new.address),'')),
   country_id=coalesce(o.country_id,new.country_id),
   city_id=coalesce(o.city_id,new.city_id),
   postal_code=coalesce(nullif(btrim(o.postal_code),''),nullif(btrim(new.postal_code),'')),
   latitude=coalesce(o.latitude,new.latitude),longitude=coalesce(o.longitude,new.longitude),
   timezone=coalesce(nullif(btrim(o.timezone),''),nullif(btrim(new.timezone),'')),
   updated_at=now(),
   field_provenance=coalesce(o.field_provenance,'{}') || jsonb_build_object('location_inheritance',
     jsonb_build_object('source_table',tg_table_name,'source_id',new.id,'at',now()))
 where o.id=new.organization_id and o.duplicate_of_id is null
   and public.entity_location_country_matches(new.country_id,new.latitude::numeric,new.longitude::numeric)
   and (new.city_id is null or exists(select 1 from cities c
     left join countries cc on cc.id=c.country_id left join countries co on co.id=new.country_id
     where c.id=new.city_id
       and (new.country_id is null or c.country_id is null or public.geo_countries_equivalent(cc.code,co.code))
       and (new.latitude is null or new.longitude is null or c.latitude is null or c.longitude is null
         or public.haversine_m(new.latitude::numeric,new.longitude::numeric,c.latitude::numeric,c.longitude::numeric)<=500000)))
   and (o.primary_venue_id=new.id or (o.primary_venue_id is null
     and not exists(select 1 from public.venues v where v.organization_id=o.id and v.id<>new.id and v.duplicate_of_id is null)
     and not exists(select 1 from public.hotels h where h.organization_id=o.id and h.id<>new.id and h.duplicate_of_id is null)))
   and (o.city_id is null or new.city_id is null or o.city_id=new.city_id)
   and (o.country_id is null or new.country_id is null or o.country_id=new.country_id)
   and (nullif(btrim(o.address),'') is null or lower(btrim(o.address))=lower(btrim(new.address)))
   and ((nullif(btrim(o.address),'') is null and nullif(btrim(new.address),'') is not null)
     or (o.country_id is null and new.country_id is not null) or (o.city_id is null and new.city_id is not null)
     or (nullif(btrim(o.postal_code),'') is null and nullif(btrim(new.postal_code),'') is not null)
     or (o.latitude is null and new.latitude is not null) or (o.longitude is null and new.longitude is not null)
     or (nullif(btrim(o.timezone),'') is null and nullif(btrim(new.timezone),'') is not null));
 return null;
end $$;

-- Restore only the exact inherited locations captured after the reviewed repair.
-- Later edits, different ownership and non-null original facts remain untouched.
create temp table _directory_geo_recovery on commit drop as
select * from jsonb_to_recordset($recovery$[{"id":"0b8080c7-4d78-4ec2-bfb6-25f0928ff5bc","venue_id":"701fb86c-77bd-4022-982b-b1268e5487d9","fingerprint":"3805182414c2938f1387d38d860229c9"},{"id":"22e58221-e45f-4576-9432-54cc8ebd62ac","venue_id":"e653756c-ac8e-43e7-b1b5-8f9c48494904","fingerprint":"c26232eb3915d1820ae8db84bf1f4a93"},{"id":"45a2d70f-b27a-4f25-a047-28c45ad91b31","venue_id":"d0523e8c-97ca-4114-8fab-096f235b65aa","fingerprint":"449d56b924872ca615744d521bdc480e"},{"id":"681e532f-9a3b-44e8-abdb-c375ca486278","venue_id":"b4b5c80e-3a05-437f-af9a-920d217c1b93","fingerprint":"3dacdfc5be56ea7f7deea19bc7884356"},{"id":"b0508f5c-641b-4a08-ad94-f38ee1d0738f","venue_id":"e384ec72-8ec6-4517-a5b1-975f21ce471a","fingerprint":"51057ba6fb4745d4933e3d8b93378368"}]$recovery$::jsonb)
 as r(id uuid,venue_id uuid,fingerprint text);
create temp table _directory_geo_restored(id uuid primary key) on commit drop;
with repaired as (
 update public.organizations o set
  address=null,city_id=null,postal_code=null,latitude=null,longitude=null,timezone=null,state=null,
  field_provenance=coalesce(o.field_provenance,'{}')||jsonb_build_object('directory_geo_recovery',
   jsonb_build_object('at',now(),'venue_id',r.venue_id,'inherited_fingerprint',r.fingerprint,
    'before',jsonb_build_object('address',o.address,'city_id',o.city_id,'postal_code',o.postal_code,
      'latitude',o.latitude,'longitude',o.longitude,'timezone',o.timezone,'state',o.state))),
  updated_at=now()
 from _directory_geo_recovery r join public.venues v on v.id=r.venue_id
 where o.id=r.id and o.primary_venue_id is null and o.duplicate_of_id is null
  and v.organization_id=o.id and v.review_status='archived'
  and v.enrichment_status#>>'{entity_type_review,resolution}'='remaining_directory_listing_repair'
  and v.enrichment_status#>>'{directory_entity_repair,organization_created}'='false'
  and v.enrichment_status#>>'{directory_entity_repair,organization_before,id}'=o.id::text
  and v.enrichment_status#>'{directory_entity_repair,organization_before,primary_venue_id}'='null'::jsonb
  and v.enrichment_status#>'{directory_entity_repair,organization_before,country_id}'=to_jsonb(o.country_id)
  and (v.enrichment_status#>'{directory_entity_repair,organization_before}') @>
   '{"address":null,"city_id":null,"postal_code":null,"latitude":null,"longitude":null,"timezone":null,"state":null}'::jsonb
  and md5(jsonb_build_object('address',o.address,'city_id',o.city_id,'country_id',o.country_id,
   'postal_code',o.postal_code,'latitude',o.latitude,'longitude',o.longitude,'timezone',o.timezone,'state',o.state)::text)=r.fingerprint
 returning o.id
) insert into _directory_geo_restored select id from repaired;

do $verify$
begin
 if exists(select 1 from public.organizations o join _directory_geo_restored r using(id)
  where o.address is not null or o.city_id is not null or o.postal_code is not null
   or o.latitude is not null or o.longitude is not null or o.timezone is not null or o.state is not null) then
  raise exception 'Directory geography recovery was changed by a location trigger';
 end if;
 raise notice 'Directory geography restored: %, stale or conflicting captures held: %',
  (select count(*) from _directory_geo_restored),
  (select count(*) from _directory_geo_recovery)-(select count(*) from _directory_geo_restored);
end $verify$;
commit;
