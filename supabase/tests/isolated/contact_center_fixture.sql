create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create schema extensions;
create extension unaccent with schema extensions;
create table auth.users(id uuid primary key,email text,created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.user_roles(user_id uuid,role text);
create table public.profiles(user_id uuid,display_name text,username text);
create table public.contact_submissions(id uuid primary key default gen_random_uuid(),name text,email text,category text,message text,user_id uuid,created_at timestamptz default now());
create table public.email_ingestions(id uuid primary key default gen_random_uuid(),from_address text,to_address text,subject text,body_text text,received_at timestamptz default now(),ai_extraction jsonb);
create table public.community_submissions(id uuid primary key default gen_random_uuid(),content_type text,data jsonb,submitted_by uuid,submitted_at timestamptz default now(),feedback_status text,github_issue_url text);
create table public.staff_message_archives(source_type text,source_id uuid,archived_by uuid,archived_at timestamptz default now(), primary key(source_type,source_id));
create table public.staff_message_replies(id uuid,source_type text,source_id uuid,sender_id uuid,created_at timestamptz default now(),outbox_id uuid,recipient text,from_address text,subject text,body text);
create table public.email_outbox(id uuid primary key,status text,last_error text);
grant usage on schema public,auth to authenticated,anon,service_role;
grant select on public.user_roles to authenticated;

insert into auth.users(id) values('00000000-0000-0000-0000-000000000001');
insert into public.user_roles values('00000000-0000-0000-0000-000000000001','admin');

create table public.search_documents(doc_id text primary key,entity_type text,entity_id uuid,title text,slug text,city text,country text,description text,safety_gated boolean,liveness_status text,quality_score integer,search_tsv tsvector);
create table public.llm_budget(caller_key text primary key,daily_cap integer);
create table public.organizations(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  claim_status text not null default 'unclaimed',
  roles text[] not null default '{}',
  duplicate_of_id uuid references public.organizations(id)
);

create table public.email_subscribers(id uuid primary key default gen_random_uuid(),email text,status text,updated_at timestamptz default now());
create table public.email_suppressions(email text primary key);
create table public.affiliate_partners(id uuid primary key default gen_random_uuid(),organization_id uuid,partner_name text,enabled boolean);
create table public.marketplace_merchants(id uuid primary key default gen_random_uuid(),organization_id uuid,display_name text,is_enabled boolean);

alter table public.organizations add column email text;
alter table public.email_outbox add recipient_user_id uuid, add recipient_email text, add template_key text,
  add payload jsonb, add category text, add campaign_id uuid, add erased_at timestamptz, add accepted_at timestamptz, add delivered_at timestamptz;
create table public.notifications(id uuid default gen_random_uuid(),user_id uuid,type text,title text,content text,read boolean,created_at timestamptz default now());
alter table public.email_outbox add created_at timestamptz default now();
