-- Run in a disposable PostgreSQL database with -v migration_file=<path>.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema api_private;
create schema auth;
create function auth.uid() returns uuid language sql as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.listing_owner_fields(text) returns text[] language sql as $$ select array['name','address'] $$;
grant usage on schema api_private to anon,authenticated,service_role;
create table public.cities(id uuid primary key,duplicate_of_id uuid,latitude double precision,longitude double precision);
create table public.venues(
  id uuid primary key,city_id uuid,safety_gated boolean,address text not null,
  street text,house_number text,address_extra text,address_normalized text,postal_code text,
  latitude numeric,longitude numeric,field_provenance jsonb,enrichment_status jsonb,name text,slug text,category text
);
create table public.events(id uuid primary key,city_id uuid,safety_gated boolean,address text,postal_code text,latitude numeric,longitude numeric,slug text,title text,status text,end_date timestamptz,start_date timestamptz);
create table public.organizations(id uuid primary key,city_id uuid,safety_gated boolean,address text,postal_code text,latitude double precision,longitude double precision);
alter table public.venues enable row level security;
grant select on public.venues to anon;
create policy fixture_public_read on public.venues for select to anon using (true);
insert into public.cities values ('00000000-0000-0000-0000-000000000001',null,47.37,8.54);
insert into public.venues(id,city_id,safety_gated,address,latitude,longitude) values
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',true,'42 Sample Street',47.31,8.62);

\i :migration_file

insert into public.venues(id,city_id,safety_gated,address,house_number,postal_code,latitude,longitude,field_provenance)
values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',true,
  '12 Sample Street','12','8000',47.33,8.55,'{"website":{"source":"registry"},"raw":{"streetAddress":"12 Sample Street","coordinates":[47.33,8.55]}}');
insert into public.events(id,city_id,safety_gated,address,postal_code,latitude,longitude,gated_location_private) values ('00000000-0000-0000-0000-000000000004',null,true,'Sample Street','12345',44.5,1.0,false);
insert into public.organizations values ('00000000-0000-0000-0000-000000000005',null,false,'Ordinary Street','12345',44.5,1.0,false);

do $$
declare report jsonb;
begin
  assert exists(select 1 from public.venues where id='00000000-0000-0000-0000-000000000003'
    and address is null and house_number is null and postal_code is null and latitude=47.37 and longitude=8.54
    and field_provenance='{"website":{"source":"registry"},"raw":{}}');
  assert exists(select 1 from public.events where address is null and latitude is null and longitude is null);
  assert exists(select 1 from public.organizations where address='Ordinary Street');
  update public.venues set name='Unrelated edit' where id='00000000-0000-0000-0000-000000000002';
  assert exists(select 1 from public.venues where address='42 Sample Street' and gated_location_private=false);
  select jsonb_agg(to_jsonb(r)) into report from public.preview_gated_location_cleanup('venues') r;
  assert public.apply_gated_location_cleanup('venues',report)=0;
  assert not has_function_privilege('anon','public.apply_gated_location_cleanup(text,jsonb,boolean)','execute');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',true);
  set local role authenticated;
  assert exists(select 1 from public.nearby_map_points(47.37,8.54,25) where id='00000000-0000-0000-0000-000000000003');
  assert not exists(select 1 from public.nearby_map_points(47.37,8.54,25) where id='00000000-0000-0000-0000-000000000002');
  reset role;
  assert public.listing_owner_snapshot('venues','00000000-0000-0000-0000-000000000002')->'values'->'address' = 'null'::jsonb;
  set local role anon;
  assert (select count(*) from public.venues)=1,'Legacy precise location escaped RLS';
  reset role;
  assert public.apply_gated_location_cleanup('venues',report,true)=1;
  assert not exists(select 1 from public.venues where address is not null);
end $$;
rollback;
