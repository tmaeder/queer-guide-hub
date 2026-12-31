create schema api_private; create schema extensions; create schema fixture;
create role anon; create role authenticated;
grant usage on schema api_private to anon,authenticated;
create table public.countries(id uuid primary key,code text);
create table public.cities(id uuid primary key,country_id uuid,name text,region_code text,region_name text,duplicate_of_id uuid,shell_status text default 'real',geonames_id bigint,latitude numeric,longitude numeric,field_provenance jsonb default '{}',timezone text);
create table public.geonames_places(id bigint primary key,country_code text,admin1 text,name text,latitude numeric,longitude numeric);
create table public.events(id uuid primary key,venue_id uuid,duplicate_of_id uuid,safety_gated boolean default false,gated_location_private boolean default false,is_public boolean default true,review_status text default 'approved',status text default 'active',data_source text,updated_at timestamptz default transaction_timestamp(),city_id uuid,country_id uuid,state text,city text,city_raw text,postal_code text,latitude numeric,longitude numeric,timezone text,start_date timestamptz,end_date timestamptz,address text);
create table public.event_sources(id uuid primary key default gen_random_uuid(),event_id uuid,source_slug text,source_url text,payload jsonb);
create table public.review_queue(id uuid primary key default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,status text,resolved_at timestamptz,resolved_by uuid,details jsonb);
-- Exact synthetic region labels only, no claim to test national resolver.
create function public.resolve_region_code(cc text,label text) returns text language sql immutable as $$select case when cc='US' and label in ('NY','New York','US-NY') then 'US-NY' when cc='US' and label in ('NJ','New Jersey','US-NJ') then 'US-NJ' end$$;
-- Deliberately synthetic polygon signal, not a geography test. Verify the
-- writer consumes the supplied exact region signal and rejects a mismatch.
create function extensions.st_makepoint(x float8,y float8) returns float8[] language sql immutable as $$select array[x,y]$$;
create function extensions.st_setsrid(pt float8[],srid integer) returns float8[] language sql immutable as $$select pt$$;
create function public.city_region_polygon_lookup(cc text,pt float8[]) returns table(region_code text) language sql immutable as $$select case when pt[1]=-73.9::float8 and pt[2]=40.75::float8 then 'US-NY' else 'US-NJ' end where cc='US'$$;
create function fixture.id(n int) returns uuid language sql immutable as $$select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
insert into public.countries values(fixture.id(1),'US');
insert into public.cities(id,country_id,name,region_code,region_name,latitude,longitude,timezone,geonames_id) values
(fixture.id(2),fixture.id(1),'Synthetic old','US-NY','New York',41,-74.5,'America/New_York',null),
(fixture.id(3),fixture.id(1),'Synthetic target','US-NY','New York',40.75,-73.9,'America/New_York',5107464);
-- Only the exact historical ZIP/GID pair is reused; all names, IDs and rows synthetic.
insert into public.geonames_places values(5107464,'US','NY','Synthetic target',40.75,-73.9);
create function fixture.event(n int,mode text,provider text default 'lgbtnetwork') returns void language plpgsql as $$
declare e public.events; evidence text; receipt jsonb; pin boolean:=provider='qcal';
begin
 insert into public.events(id,venue_id,duplicate_of_id,safety_gated,gated_location_private,is_public,status,data_source,city_id,country_id,state,city,postal_code,latitude,longitude,timezone,start_date,end_date,address)
 values(fixture.id(n),case when mode='linked' then fixture.id(900) end,case when mode='duplicate' then fixture.id(901) end,
 mode='safety',mode='private',mode<>'hidden','active',provider,fixture.id(2),fixture.id(1),'NY','Synthetic target','11103',
 case when pin then 40.75 else 41 end,case when mode='polygon' then -73.899 when pin then -73.9 else -74.5 end,
 case when mode='timezone' then 'America/Chicago' else 'America/New_York' end,
 '2026-01-01T10:00Z','2026-01-01T11:00Z','Synthetic street 42') returning * into e;
 receipt:=jsonb_build_object('raw',jsonb_build_object('country','US','postal','11103','city',case when mode='raw_mismatch' then 'Other' else 'Synthetic target' end,'state','NY'),
 'normalized',jsonb_build_object('location',jsonb_strip_nulls(jsonb_build_object('postal_code',case when mode='normalized_mismatch' then '11105' else '11103' end,'city','Synthetic target','state','NY','lat',case when pin then e.latitude end,'lng',case when pin and mode='pin_mismatch' then -73.8 when pin then e.longitude end))));
 if mode<>'missing_receipt' then insert into public.event_sources(event_id,source_slug,source_url,payload)
 values(e.id,provider,case when provider='lgbtnetwork' then 'https://lgbtnetwork.org/events/synthetic-fixture' else 'https://qcal.app/events/synthetic-fixture' end,receipt);end if;
 if mode='multiple_receipts' then insert into public.event_sources(event_id,source_slug,source_url,payload) values(e.id,provider,'https://lgbtnetwork.org/events/synthetic-fixture-2',receipt);end if;
 evidence:=md5(concat_ws('|',e.city_id,e.country_id,'distant city',e.state,e.city,'US-NY','US-NY',e.latitude::float8,e.longitude::float8,e.safety_gated));
 insert into public.review_queue(id,entity_type,entity_id,review_type,status,details)
 values(fixture.id(n+10000),'event',e.id,'city_link_conflict','pending',
 jsonb_build_object('restricted','false','linked_region','US-NY','expected_region','US-NY','reason','distant city','city_id',e.city_id,'evidence',case when mode='stale' then 'stale' else evidence end)
 ||case when mode='held' then '{"manual_hold":true}'::jsonb else '{}'::jsonb end);
 if mode='human_decision' then insert into public.review_queue(entity_type,entity_id,review_type,status,details) values('event',e.id,'city_link_conflict','rejected',jsonb_build_object('evidence',evidence));end if;
end$$;
