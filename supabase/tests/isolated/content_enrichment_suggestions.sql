\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role;
create type public.app_role as enum ('admin');
create schema api_private;
create function public.has_role_jwt(public.app_role) returns boolean language sql as
$$ select current_setting('test.is_admin',true)='true' $$;
create function public.url_host(text) returns text language sql immutable as
$$ select lower(regexp_replace(split_part(regexp_replace($1,'^https?://',''), '/', 1),'^www\.','')) $$;
create function public.listing_source_kind(text) returns text language sql immutable as $$ select null::text $$;
create function public.chain_homepage_requires_property(text) returns boolean language sql immutable as $$ select false $$;
create function public.strip_content_url_tracking(text) returns text language sql immutable as $$ select $1 $$;
create table public.content_link_checks (
  entity_id uuid,field text,input_url text,suspicious boolean,link_status text
);
create table public.venues (
  id uuid primary key, website text, country_id uuid, city_id uuid, review_status text, closed_at timestamptz,
  duplicate_of_id uuid, safety_gated boolean, address text, email text, phone text, social_links jsonb
);
create table public.organizations (
  id uuid primary key, website text, country_id uuid, city_id uuid, status text, duplicate_of_id uuid,
  safety_gated boolean, address text, email text, phone text, social jsonb
);
create table public.countries (id uuid primary key, name text, code text);
create table public.cities (
  id uuid primary key, country_id uuid, duplicate_of_id uuid, name text, name_en text, geonames_id bigint
);
create table public.city_aliases (city_id uuid, alias text);
grant select on public.venues,public.organizations,public.cities,public.countries,public.city_aliases,public.content_link_checks
  to authenticated,service_role;
grant update on public.venues,public.organizations to service_role;
\i :migration

insert into public.countries values ('30000000-0000-0000-0000-000000000001','Switzerland','CH');
insert into public.cities values ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',null,'Zürich','Zurich',2657896);
insert into public.venues(id,website,review_status,safety_gated,email) values
  ('10000000-0000-0000-0000-000000000001','https://example.org/','approved',false,'existing@example.org'),
  ('10000000-0000-0000-0000-000000000002','https://example.org/','approved',true,null);
insert into public.organizations(id,website,status,safety_gated) values
  ('20000000-0000-0000-0000-000000000001','https://second.example.org/','active',false);
set role service_role;
do $$
declare sample jsonb := '[
  {"field":"address","value":"42 Example Street","source_url":"https://www.example.org/contact","method":"json_ld","confidence":0.9},
  {"field":"email","value":"new@example.org","source_url":"https://example.org/contact","method":"mailto","confidence":0.95},
  {"field":"city","value":{"city":"Zurich","country":"CH"},"source_url":"https://example.org/contact","method":"json_ld","confidence":0.9},
  {"field":"phone","value":"+41441234567","source_url":"https://other.org/contact","method":"tel","confidence":0.95}
]';
begin
  assert public.record_website_enrichment('venues','10000000-0000-0000-0000-000000000001','https://example.org/','checked',sample)=3;
  assert public.record_website_enrichment('venues','10000000-0000-0000-0000-000000000001','https://example.org/','checked',sample)=0;
  assert public.record_website_enrichment('venues','10000000-0000-0000-0000-000000000002','https://example.org/','checked',sample)=0;
  assert (select count(*) from public.content_enrichment_suggestions)=3;
  assert (select count(*) from public.content_enrichment_due)=1;
  assert (select address from public.venues where id='10000000-0000-0000-0000-000000000001') is null;
end;
$$;
reset role;
set role authenticated;
do $$
declare decision jsonb;
begin
  assert (select count(*) from public.content_enrichment_suggestions)=0;
  begin
    perform public.decide_content_enrichment('{}',true);
    raise exception 'Non-admin review succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('test.is_admin','true',true);
  decision := public.decide_content_enrichment(array(select id from public.content_enrichment_suggestions),true);
  assert decision='{"accepted":2,"rejected":0,"stale":1}'::jsonb;
end;
$$;
reset role;
do $$
begin
  assert (select address='42 Example Street' and email='existing@example.org'
    and city_id='40000000-0000-0000-0000-000000000001' from public.venues
    where id='10000000-0000-0000-0000-000000000001');
  update public.venues set safety_gated=true where id='10000000-0000-0000-0000-000000000001';
  assert not exists (select 1 from public.content_enrichment_suggestions where value='"42 Example Street"'::jsonb);
end;
$$;
