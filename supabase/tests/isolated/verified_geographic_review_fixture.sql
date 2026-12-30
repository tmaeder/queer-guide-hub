-- Test-only disposable database schema. All records use synthetic IDs and
-- operator labels; only exact whitelist literals already in the historical
-- migration may be copied into synthetic fixtures by the test.
create schema api_private;
create schema fixture;
create role anon;
create role authenticated;
create role service_role;
grant usage on schema public,api_private to anon,authenticated,service_role;

create table public.countries(id uuid primary key,code text not null);
create table public.cities(id uuid primary key,country_id uuid,geonames_id bigint,
 name text,region_code text,region_name text,duplicate_of_id uuid,shell_status text default 'real',
 latitude numeric,longitude numeric,postal_codes text[] default '{}');
create table public.venues(id uuid primary key,name text,city_id uuid,country_id uuid,city text,city_raw text,
 state text,postal_code text,address text,latitude numeric,longitude numeric,review_status text default 'approved',
 safety_gated boolean default false,gated_location_private boolean default false,category text default 'bar',
 duplicate_of_id uuid,closed_at timestamptz,seo_indexable boolean default true,geocode_attempted boolean default false,
 updated_at timestamptz default transaction_timestamp());
create table public.organizations(id uuid primary key,name text,city_id uuid,country_id uuid,city_raw text,
 state text,address text,postal_code text,latitude numeric,longitude numeric,status text default 'active',
 duplicate_of_id uuid,safety_gated boolean default false,gated_location_private boolean default false,
 primary_venue_id uuid,updated_at timestamptz default transaction_timestamp());
create table public.events(id uuid primary key,venue_id uuid,city_id uuid,country_id uuid,city text,state text,
 updated_at timestamptz default transaction_timestamp());
create table public.event_sources(event_id uuid);
create table public.venue_sources(id uuid primary key default gen_random_uuid(),venue_id uuid,payload jsonb,
 source_slug text default 'synthetic-fixture',payload_hash text default 'synthetic-fixture');
create table public.review_queue(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,
 review_type text,status text,details jsonb default '{}',created_at timestamptz default now(),
 resolved_at timestamptz,resolved_by uuid);
create table public.ingestion_staging(id uuid primary key,review_status text,disposition text);

-- Baseline region dictionary is not a definition in the historical source
-- migrations being tested. Supply only the exact fixture labels/codes; this
-- is not a resolver test. Haversine and source receipt conflict checks below
-- are loaded from their actual existing migration definitions.
create function public.resolve_region_code(cc text,label text) returns text
language sql immutable set search_path='' as $$
 select case
  when cc='AR' and label='Autonomous City of Buenos Aires' then 'AR-C'
  when cc='AR' and label='Buenos Aires Province' then 'AR-B'
  when cc='ES' and label='Basque Country' then 'ES-PV'
  when label~'^[A-Z]{2}-[A-Z0-9]+$' and left(label,2)=cc then label
  else null end
$$;
create function public.geo_subdivision_root(code text) returns text
language sql immutable as $$select code$$;

-- Previous unrelated workflow arms are not invoked by this fixture. Fail
-- loudly if a test ever tries to execute the entire automatic writer chain.
create function api_private.reconcile_verified_venue_regions() returns integer
language plpgsql as $$begin raise exception 'Fixture must not invoke unrelated writer';end$$;
create function api_private.reconcile_us_event_receipts() returns integer
language plpgsql as $$begin raise exception 'Fixture must not invoke unrelated writer';end$$;
create function api_private.review_city_target(public.review_queue) returns uuid
language plpgsql as $$begin raise exception 'Fixture must not invoke unrelated writer';end$$;

create function fixture.id(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;

-- All builder calls insert only into this in-memory PGlite database.
create function fixture.venue(n int, city_n int,label text,street text,pc text,
 lat numeric,lng numeric,venue_city text default null,venue_state text default null)
returns void language sql as $$
 insert into public.venues(id,name,city_id,country_id,city,city_raw,state,address,postal_code,latitude,longitude)
 select fixture.id(n),label,c.id,c.country_id,coalesce(venue_city,c.name),null,
  venue_state,street,pc,lat,lng from public.cities c where c.id=fixture.id(city_n)
$$;

create function fixture.receipt(n int,source_city text,pc text,cc text,
 lat numeric,lng numeric,source_state text default null,source_street text default null)
returns void language sql as $$
 insert into public.venue_sources(venue_id,payload)
 select id,jsonb_build_object('normalized',jsonb_build_object('location',
  jsonb_strip_nulls(jsonb_build_object('city',source_city,'postal_code',pc,'country_code',cc,
   'address',coalesce(source_street,address),'lat',lat::float8::text,'lng',lng::float8::text,'state',source_state))),
  'raw',jsonb_build_object('city',source_city,'country',cc))
 from public.venues where id=fixture.id(n)
$$;

-- Build the exact fingerprint from synthetic native row values; held/stale
-- variants differ only in the hold flag or fingerprint, not eligibility.
create function fixture.review(n int,kind text,reason text,expected_region text,mode text default 'ready')
returns void language plpgsql as $$
declare row jsonb; c public.cities; evidence text; label text; gated boolean;
begin
 if kind='venue' then select to_jsonb(v) into strict row from public.venues v where id=fixture.id(n);
 else select to_jsonb(o) into strict row from public.organizations o where id=fixture.id(n);end if;
 select * into strict c from public.cities where id=(row->>'city_id')::uuid;
 label:=case when kind='venue' then row->>'city' else row->>'city_raw' end;
 gated:=(row->>'safety_gated')::boolean;
 evidence:=md5(concat_ws('|',c.id,c.country_id,reason,
  case when c.region_code='AR-C' and expected_region='AR-B' and reason='region conflict' then c.name else row->>'state' end,
  label,c.region_code,expected_region,(row->>'latitude')::float8,(row->>'longitude')::float8,gated));
 insert into public.review_queue(id,entity_type,entity_id,review_type,status,details)
 values(fixture.id(n+10000),kind,fixture.id(n),'city_link_conflict','pending',
  jsonb_build_object('reason',reason,'restricted','false','linked_region',c.region_code,
    'expected_region',expected_region,'linked_city',c.name,'city_id',c.id,
    'evidence',case when mode='stale' then 'stale' else evidence end) ||
    case when mode='held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end);
end
$$;
