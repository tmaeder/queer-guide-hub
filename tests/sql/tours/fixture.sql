create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create extension if not exists pgcrypto;
create table public.event_types(slug text primary key,name text,description text,icon text,is_active boolean);
create table public.countries(id uuid primary key default gen_random_uuid(),code text,name text,slug text,duplicate_of_id uuid);
create table public.organizations(id uuid primary key default gen_random_uuid(),name text,website_domain text,duplicate_of_id uuid,created_at timestamptz default now());
create function public.org_mint(text,text,uuid,uuid,uuid,text,jsonb,text) returns uuid language plpgsql as $$
declare result uuid; begin insert into organizations(name,website_domain) values($1,split_part($2,'/',3)) returning id into result; return result; end $$;
create function public.has_role_jwt(text) returns boolean language sql stable as $$select coalesce(current_setting('qg.test_admin',true),'false')='true'$$;
create table public.events(
 id uuid primary key default gen_random_uuid(),slug text unique,title text,description text,event_type text,
 start_date timestamptz,end_date timestamptz,country_id uuid,country text,timezone text,website text,ticket_url text,
 organizer_name text,organizer_id uuid,price_min numeric,currency text,is_free boolean,is_public boolean default true,
 status text,review_status text,data_source text,external_id text,field_provenance jsonb,duplicate_of_id uuid,
 target_groups text[],accessibility_attributes text[],age_restriction text,
 safety_gated boolean default false,created_at timestamptz default now()
);
alter table public.events enable row level security;
grant select on public.events to anon,authenticated;
create policy event_read on public.events for select using(is_public and not safety_gated);
insert into public.events(slug,title,event_type,start_date,end_date,website,is_public,status,review_status)
values('existing-mekong-cruise','Existing cruise','cruise','2027-02-20','2027-02-27','https://outadventures.com/gay-tours/vietnam-cambodia-mekong-gay-river-cruise/?departure=48706',true,'active','approved');

create function public.cruise_country_risk(uuid) returns jsonb language sql stable as $$select '{"high_risk":false,"criminalized":false,"death_penalty":"none"}'::jsonb$$;

create function public.normalize_event_target_groups(text[]) returns text[] language sql as $$select $1$$;
create function public.normalize_event_accessibility(text[]) returns text[] language sql as $$select $1$$;
create function public.normalize_age_restriction(text) returns text language sql as $$select $1$$;

create function public.normalize_event_taxonomy() returns trigger language plpgsql as $$
begin
 new.event_type := lower(btrim(coalesce(new.event_type,'')));
 if not exists(select 1 from public.event_types where slug=new.event_type) then new.event_type := 'other'; end if;
 return new;
end $$;
create trigger trg_events_taxonomy before insert or update on public.events for each row execute function public.normalize_event_taxonomy();
insert into public.event_types(slug) values ('cruise'),('other');

create table public.i18n_translation_targets (id uuid primary key default gen_random_uuid(), table_name text, field text, locale text, batch_limit integer, enabled boolean, priority integer, unique(table_name,field,locale));
create function public.translation_locales() returns text[] language sql immutable as $$select array['de','fr','es','it','pt','ru','zh','ja','ko','ar']::text[]$$;
