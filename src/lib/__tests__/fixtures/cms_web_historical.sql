create schema api_private;
create schema cron;
create role anon;
create role authenticated;
create role service_role;
create table cron.job(jobname text primary key,active boolean not null);
create table public.admin_automations(slug text primary key,enabled boolean not null,lifecycle_state text not null);
create table public.event_sources(id uuid primary key,event_id uuid,source_url text,is_primary boolean,last_seen_at timestamptz);
create table public.events(id uuid primary key,festival_id uuid,website text,is_public boolean,review_status text,safety_gated boolean,start_date timestamptz);
create table public.personality_sources(id uuid primary key,personality_id uuid,source_url text,is_primary boolean,last_seen_at timestamptz);
create table public.news_sources(id uuid primary key,url text);
create table public.cities(id uuid primary key,name text);
create table api_private.cms_relevance(
 source_table text,source_id uuid,web_due timestamptz,web_input jsonb,
 web_revision timestamptz,updated_at timestamptz,score integer,web_lease uuid,
 web_verdict text,web_url text,web_quote text,web_checked_at timestamptz,
 web_attempts integer default 0,primary key(source_table,source_id)
);
-- Minimal synthetic predecessors: never connect to an actual source or scheduler.
create function api_private.web_input(t text,r jsonb) returns jsonb language sql stable as $$
 select case when r?'website' then jsonb_build_object('url',r->>'website') else '{"skip":"missing"}'::jsonb end
$$;
revoke all on function api_private.web_input(text,jsonb) from public,anon,authenticated;
create function api_private.directory_visible(text,uuid) returns boolean language sql stable as $$select false$$;
create table api_private.synthetic_observed_schedule(jobname text primary key,active boolean);
create function api_private.capture_directory_schedule() returns void language sql as $$
 insert into api_private.synthetic_observed_schedule
 select j.jobname,j.active from cron.job j join
 (values ('directory_check_start'),('directory_image_worker')) n(name) on n.name=j.jobname
 on conflict(jobname) do update set active=excluded.active
$$;
insert into cron.job values
 ('directory_check_start',false),('directory_image_worker',false),
 ('cms-web-stage',false),('cms-web-linked-sources',false),('cms_web_relevance',false);
insert into public.admin_automations values('cms_web_relevance',true,'active');
grant usage on schema api_private to anon,authenticated,service_role;
