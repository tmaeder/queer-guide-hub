create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
      create schema extensions;
      -- Model the deployed PostGIS bounding-box predicate in PGlite; production uses real PostGIS.
      create function extensions.st_makepoint(float8,float8) returns point language sql immutable as $$select point($1,$2)$$;
      create function extensions.st_makeenvelope(float8,float8,float8,float8) returns box language sql immutable as $$select box(point($1,$2),point($3,$4))$$;
      create function extensions.overlaps_box(point,box) returns boolean language sql immutable as $$select $1 <@ $2$$;
      create operator extensions.&& (leftarg=point,rightarg=box,function=extensions.overlaps_box);
create type public.app_role as enum('admin','user');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table venues(id uuid primary key,name text,slug text,city_id uuid,country_id uuid,city text,country text,state text,postal_code text,address text,street text,house_number text,address_extra text,latitude numeric,longitude numeric,organization_id uuid,duplicate_of_id uuid,review_status text default 'approved',safety_gated boolean default false,gated_location_private boolean default false,sensitivity_flags jsonb,category text default 'bar',closed_at timestamptz,closure_status text default 'open',seo_indexable boolean default true,verified boolean default true,is_featured boolean default false,data_source text default 'spartacus',external_id text default 'exact-source',updated_at timestamptz default now());
create table events(id uuid,venue_id uuid,organizer_id uuid,city_id uuid);
create table organizations(id uuid,primary_venue_id uuid);
create table venue_sources(id uuid,venue_id uuid,payload jsonb);
create table trip_places(id uuid,venue_id uuid references venues(id));
create table venue_checkins(id uuid,user_id uuid,venue_id uuid references venues(id));
create table venue_personal_visits(id uuid,user_id uuid,venue_id uuid references venues(id));
create table review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
create table admin_review_repairs(id bigint generated always as identity,entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*70000$$;
-- Simulates a bad native trigger to prove the transactional postcondition rolls back.
create function public.fixture_bad_location_trigger() returns trigger language plpgsql as $$begin if new.postal_code='99999' then new.organization_id='ff000000-0000-0000-0000-000000000500';end if;return new;end$$;
create trigger fixture_bad_location before update on venues for each row execute function public.fixture_bad_location_trigger();
alter table venue_sources add source_slug text,add source_entity_id text,add payload_hash text,add primary key(id),add foreign key(venue_id) references venues(id);
alter table venues add booking_url text,add website text;
create table public.admin_review_cases(id uuid primary key,family text,stage text,required_role text,active boolean,review_member_count int,review_queue_type text,members jsonb,fingerprint text);
create function public.resolve_region_code(text,text) returns text language sql immutable as $$select case when $1='AR' and $2='Buenos Aires' then 'AR-B' when $1='AR' and $2='Autonomous City of Buenos Aires' then 'AR-C' end$$;
create function public.geo_subdivision_root(text) returns text language sql immutable as $$select $1$$;
create function public.is_private_host_listing(text,text) returns boolean language sql immutable as $$select coalesce($1 like '%private.example%',false) or coalesce($2 like '%private.example%',false)$$;
create function api_private.resolve_content_identity(text,jsonb) returns uuid language sql stable as $$select null::uuid$$;
create function public.fixture_caba_bad_trigger() returns trigger language plpgsql as $$begin if current_setting('test.bad',true)='on' then new.postal_code='BROKEN';end if;return new;end$$;
create trigger fixture_caba_bad before update on venues for each row execute function public.fixture_caba_bad_trigger();
grant usage on schema auth to authenticated,anon,service_role;

create function public.fixture_caba_bad_after_trigger() returns trigger language plpgsql as $$begin if current_setting('test.bad',true)='after' and new.state is distinct from old.state then update public.venues set postal_code='BROKEN' where id=new.id;end if;return new;end$$;
create trigger fixture_caba_bad_after after update on venues for each row execute function public.fixture_caba_bad_after_trigger();
