create schema api_private;
create schema cron;
create table cron.job(jobname text,schedule text,command text);
create table public.image_assets(id uuid primary key,created_at timestamptz,status text,optimization_status text,metadata jsonb);
create table public.image_asset_links(asset_id uuid,entity_type text,entity_id uuid);
create table public.admin_automations(slug text primary key,name text,description text,managed_by text,enabled boolean,trigger jsonb,conditions jsonb,action jsonb,schedule text,lifecycle_state text,consecutive_failures integer default 0,updated_at timestamptz);
create table public.marketplace_listings(id uuid,status text,attributes_extracted_at timestamptz,link_checked_at timestamptz,last_seen_at timestamptz,department text,taxonomy_version integer,subcategory_group text,taxonomy_model_status text,taxonomy_model_attempts integer,description text,description_i18n jsonb);
create function public.sync_automations_to_cron(boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
insert into cron.job values ('news_podcast_text','*/5 * * * *','select 1;'),('logo-quality-refresh','17 2 * * 0','select 2;');
insert into public.admin_automations(slug,enabled,lifecycle_state,consecutive_failures,schedule) values ('marketplace_image_optimize',false,'auto_paused',3,'*/2 * * * *');
insert into public.image_assets values(gen_random_uuid(),now(),'active','pending','{}');
insert into public.marketplace_listings values(gen_random_uuid(),'active',null,null,null,'other',4,'other','pending',0,'','{}');
insert into public.image_asset_links select id,'marketplace_listing',(select id from public.marketplace_listings limit 1) from public.image_assets;

create role anon;
create role authenticated;
create role service_role;

create schema net;
create schema vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$select 1::bigint$$;
create table public.ingestion_staging(id uuid primary key,target_table text,disposition text,updated_at timestamptz default now(),raw_data jsonb,normalized_data jsonb,ai_validation_status text default 'pending',dedup_status text default 'pending',review_status text default 'auto');
create function public.commit_city_staging_batch(integer) returns table(staging_id uuid,city_id uuid,action text) language sql as $$select null::uuid,null::uuid,'inserted'::text where false$$;
insert into public.admin_automations(slug,enabled) select unnest(array['city_drain_normalize','city_drain_validate','city_drain_dedup','city_drain_review','city_drain_commit']),true;

alter table public.ingestion_staging add column source_type text,add column entity_type text,
 add column error_message text,add column created_at timestamptz default now();
