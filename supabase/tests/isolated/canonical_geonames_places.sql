-- Run on a disposable PostgreSQL database.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema api_private;
create schema extensions;
create extension pg_trgm with schema extensions;
create table public.countries(id uuid primary key,code text,name text);
create table public.cities(id uuid primary key,name text,name_en text,country_id uuid,duplicate_of_id uuid,region_code text);
create table public.events(id uuid primary key,city text,country text check(country ~ '^[A-Z]{2}$'),city_id uuid,country_id uuid,safety_gated boolean);
create table public.venues(id uuid primary key,city text,country text check(country ~ '^[A-Z]{2}$'),city_id uuid,country_id uuid,safety_gated boolean);
create table public.organizations(id uuid primary key,city_id uuid,country_id uuid,safety_gated boolean);
create table public.marketplace_brands(id uuid primary key,organization_id uuid);
\ir ../../migrations/99991797885054_canonical_geonames_places.sql
\ir ../../migrations/99991797921455_canonical_content_country_codes.sql

insert into public.geonames_places values
 (2657896,'Zürich','Zurich',array['Zuerich'],'CH','ZH',47.37,8.54,421878,'Zurich');
insert into public.countries values ('00000000-0000-0000-0000-000000000001','CH','Switzerland');
insert into public.cities values ('00000000-0000-0000-0000-000000000002','Zürich',null,'00000000-0000-0000-0000-000000000001',null,'ZH');

do $$
declare
  city uuid := '00000000-0000-0000-0000-000000000002';
  event uuid := '00000000-0000-0000-0000-000000000003';
  unlinked uuid := '00000000-0000-0000-0000-000000000004';
  org uuid := '00000000-0000-0000-0000-000000000005';
begin
  assert exists(select 1 from public.preview_city_geonames() where geonames_id=2657896 and method='exact');
  assert not public.bind_city_geonames(city,'Zürich',2657896);
  assert not public.bind_city_geonames(city,'Changed name',2657896,true);
  assert public.bind_city_geonames(city,'Zürich',2657896,true);
  assert (select name_en from public.cities where id=city)='Zurich';
  assert exists(select 1 from public.search_bound_geonames_cities('Zuerich') where id=city and name='Zurich');
  insert into public.events(id,city,city_id) values(event,'Zuerich',city);
  assert (select city_raw from public.events where id=event)='Zuerich';
  assert (select e.city from public.events e where e.id=event)='Zurich';
  assert (select country from public.events where id=event)='CH';
  insert into public.venues(id,city,country,city_id) values(gen_random_uuid(),'Zuerich','CH',city);
  assert (select country='CH' and city_raw='Zuerich' and city_place_id=2657896 from public.venues);
  assert (select city_place_id from public.events where id=event)=2657896;
  update public.events set country_id=null where id=event;
  assert (select country_id from public.events where id=event)='00000000-0000-0000-0000-000000000001';
  insert into public.events(id,city,country_id) values(unlinked,'Zuerich','00000000-0000-0000-0000-000000000001');
  assert exists(select 1 from public.preview_canonical_content_cities('events') r
    where r.id=unlinked and r.city_id=city and r.method='alias');
  assert not public.apply_canonical_content_city('events',unlinked,null,city);
  assert public.apply_canonical_content_city('events',unlinked,null,city,true);
  assert (select city_place_id from public.events where id=unlinked)=2657896;
  insert into public.organizations(id,city_id) values(org,city);
  insert into public.marketplace_brands(id,organization_id) values(gen_random_uuid(),org);
  assert (select city_place_id from public.marketplace_brands)=2657896;
  assert not has_function_privilege('anon','public.bind_city_geonames(uuid,text,integer,boolean)','execute');
end $$;
rollback;
