create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,country_id uuid,latitude numeric,longitude numeric);
insert into countries values(md5('DE')::uuid,'DE');
insert into cities values(md5('Berlin')::uuid,md5('DE')::uuid,52,13);
create function entity_location_country_matches(uuid,numeric,numeric) returns boolean language sql as $$select true$$;
create function geo_countries_equivalent(text,text) returns boolean language sql as $$select $1=$2$$;
create function haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;
create table organizations(id uuid primary key,name text,roles text[] default array['community'],
 country_id uuid,city_id uuid,address text,postal_code text,latitude numeric,longitude numeric,
 timezone text,state text,primary_venue_id uuid,duplicate_of_id uuid,
 field_provenance jsonb default '{"existing_source":{"keep":true}}',updated_at timestamptz default now());
create table venues(id uuid primary key,organization_id uuid,duplicate_of_id uuid,country_id uuid,
 city_id uuid,address text,postal_code text,latitude numeric,longitude numeric,timezone text,
 review_status text default 'approved',enrichment_status jsonb default '{}');
create table hotels(id uuid primary key,organization_id uuid,duplicate_of_id uuid,country_id uuid,
 city_id uuid,address text,postal_code text,latitude numeric,longitude numeric,timezone text);
-- APPLY LOCATION FUNCTIONS HERE --
revoke all on function sync_entity_location_to_organization() from public,anon,authenticated;
create trigger zz_location_org_sync after insert or update of organization_id,address,city_id,country_id,
 postal_code,latitude,longitude,timezone on venues for each row execute function sync_entity_location_to_organization();
create trigger zz_location_org_sync after insert or update of organization_id,address,city_id,country_id,
 postal_code,latitude,longitude,timezone on hotels for each row execute function sync_entity_location_to_organization();
create trigger aa_location_primary before insert or update of primary_venue_id on organizations
 for each row execute function inherit_primary_entity_location();
-- Model the separate state derivation after the real sync fills city_id.
create function fixture_state() returns trigger language plpgsql as $$begin
 if new.city_id is not null and new.state is null then new.state:='Berlin';end if;return new;end$$;
create trigger fixture_state before insert or update of city_id on organizations for each row execute function fixture_state();
insert into organizations(id,name,country_id)
 select md5('geo-org'||n)::uuid,'Canonical organization '||n,md5('DE')::uuid from generate_series(1,10)n;
insert into venues(id,country_id,city_id,address,postal_code,latitude,longitude,timezone,review_status,enrichment_status)
 select md5('geo-venue'||n)::uuid,md5('DE')::uuid,md5('Berlin')::uuid,'Shared office '||n,'10115',52,13,'Europe/Berlin','archived',
 jsonb_build_object('nonvenue_candidate',jsonb_build_object('status','confirmed'),
  'entity_type_review',jsonb_build_object('resolution','remaining_directory_listing_repair'),
  'directory_entity_repair',jsonb_build_object('organization_created',false,'organization_before',to_jsonb(o)))
 from generate_series(1,5)n join organizations o on o.id=md5('geo-org'||n)::uuid;
update venues v set organization_id=o.id from generate_series(1,5)n join organizations o on o.id=md5('geo-org'||n)::uuid
 where v.id=md5('geo-venue'||n)::uuid;
do $$begin
 assert (select count(*)=5 from organizations where address is not null and city_id is not null and postal_code is not null
  and latitude is not null and longitude is not null and timezone is not null and state is not null and primary_venue_id is null),
  'Actual pre-fix sync did not reproduce inherited nonvenue geography';
end$$;
create table geography_fixture_manifest as
select jsonb_build_object('id',o.id,'venue_id',v.id,'fingerprint',md5(jsonb_build_object(
 'address',o.address,'city_id',o.city_id,'country_id',o.country_id,'postal_code',o.postal_code,
 'latitude',o.latitude,'longitude',o.longitude,'timezone',o.timezone,'state',o.state)::text)) manifest
from organizations o join venues v on v.organization_id=o.id;
-- Preserve concurrent edits, protected original facts and a new valid primary.
update organizations set address='Later researched address' where id=md5('geo-org3')::uuid;
update venues set enrichment_status=jsonb_set(enrichment_status,
 '{directory_entity_repair,organization_before,city_id}',to_jsonb(md5('Berlin')::uuid)) where id=md5('geo-venue4')::uuid;
insert into venues(id,organization_id,country_id,city_id,address)
 values(md5('new-primary')::uuid,md5('geo-org5')::uuid,md5('DE')::uuid,md5('Berlin')::uuid,'Shared office 5');
update organizations set primary_venue_id=md5('new-primary')::uuid where id=md5('geo-org5')::uuid;
create table geography_held_before as select id,to_jsonb(o) row_data from organizations o
 where id in(md5('geo-org3')::uuid,md5('geo-org4')::uuid,md5('geo-org5')::uuid);
create table sync_security_before as select prosecdef,proconfig,proacl,provolatile,proowner from pg_proc
 where oid='sync_entity_location_to_organization()'::regprocedure;
-- APPLY GEOGRAPHY RECOVERY HERE --
do $$begin
 assert (select count(*)=2 from organizations where id in(md5('geo-org1')::uuid,md5('geo-org2')::uuid)
  and address is null and city_id is null and postal_code is null and latitude is null and longitude is null
  and timezone is null and state is null and primary_venue_id is null
  and country_id=md5('DE')::uuid and roles=array['community']
  and field_provenance#>>'{existing_source,keep}'='true' and field_provenance?'directory_geo_recovery'),
  'Recovery failed to restore original geography or preserve canonical facts';
 assert not exists(select 1 from organizations o join geography_held_before b using(id)
  where to_jsonb(o) is distinct from b.row_data),'Recovery overwrote a changed or protected organization';
 assert (select row(p.prosecdef,p.proconfig,p.proacl,p.provolatile,p.proowner)=row(b.prosecdef,b.proconfig,b.proacl,b.provolatile,b.proowner)
  from pg_proc p cross join sync_security_before b where p.oid='sync_entity_location_to_organization()'::regprocedure),
  'Location helper security changed';
 assert not has_function_privilege('authenticated','sync_entity_location_to_organization()','execute'),'Location helper became public';
end$$;
update venues set address='Another retired office' where id=md5('geo-venue1')::uuid;
insert into venues(id,organization_id,country_id,city_id,address,postal_code,latitude,longitude,timezone,review_status,enrichment_status)
 select md5('geo-venue'||n)::uuid,md5('geo-org'||n)::uuid,md5('DE')::uuid,md5('Berlin')::uuid,'Physical facility '||n,'10115',52,13,'Europe/Berlin',
 case when n=7 then 'archived' else 'approved' end,
 case when n=6 then '{"nonvenue_candidate":{"status":"rejected"}}'::jsonb
  when n=8 then '{"nonvenue_candidate":{"status":"confirmed"}}'::jsonb else '{}'::jsonb end
 from generate_series(6,9)n;
-- Hotels deliberately have no venue review-status or enrichment columns.
insert into hotels values(md5('geo-hotel')::uuid,md5('geo-org10')::uuid,null,md5('DE')::uuid,
 md5('Berlin')::uuid,'Hotel address','10115',52,13,'Europe/Berlin');
do $$begin
 assert (select count(*)=3 from organizations where id in(md5('geo-org6')::uuid,md5('geo-org9')::uuid,md5('geo-org10')::uuid)
  and address is not null and city_id=md5('Berlin')::uuid),'Physical venue, rejected heuristic or hotel inheritance regressed';
 assert (select count(*)=3 from organizations where id in(md5('geo-org1')::uuid,md5('geo-org7')::uuid,md5('geo-org8')::uuid)
  and address is null and city_id is null and postal_code is null and latitude is null and longitude is null
  and timezone is null and state is null),'Archived or confirmed nonvenue still supplies geography';
end$$;
