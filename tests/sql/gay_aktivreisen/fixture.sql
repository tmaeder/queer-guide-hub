do $$begin create role anon;exception when duplicate_object then null;end$$;
do $$begin create role authenticated;exception when duplicate_object then null;end$$;
do $$begin create role service_role;exception when duplicate_object then null;end$$;
create table event_types(slug text primary key,name text,description text,icon text,is_active boolean);
create table countries(id uuid primary key,code text,name text,slug text,duplicate_of_id uuid);
create table organizations(id uuid primary key default gen_random_uuid(),name text,website text,website_domain text,duplicate_of_id uuid,created_at timestamptz default now());
create table events(id uuid primary key default gen_random_uuid(),slug text unique,title text,title_i18n jsonb,
 description text,description_i18n jsonb,images text[],event_type text,start_date timestamptz,end_date timestamptz,
 country_id uuid,country text,timezone text,website text,ticket_url text,organizer_name text,
 price_min numeric,currency text,is_free boolean,is_public boolean default true,status text default 'active',
 review_status text default 'approved',data_source text,external_id text,field_provenance jsonb,
 duplicate_of_id uuid,created_at timestamptz default now());
create function has_role_jwt(text) returns boolean language sql as $$select false$$;
create function cruise_country_risk(uuid) returns jsonb language sql as $$select '{"high_risk":false}'::jsonb$$;
create function org_mint(text,text,uuid,uuid,text,text,jsonb,text) returns uuid language plpgsql as $$
declare result uuid;begin
 insert into organizations(name,website,website_domain) values($1,$2,regexp_replace(regexp_replace($2,'^https://(www\.)?',''),'/.*','')) returning id into result;
 return result;end$$;
alter table events enable row level security;
create policy event_read on events for select using(is_public);
grant select on events,countries to anon,authenticated;
