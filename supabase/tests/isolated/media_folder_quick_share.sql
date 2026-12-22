-- Run on a disposable PostgreSQL database.
begin;
create role anon;
create role authenticated;
create schema auth;
create schema api_private;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable
  as $$ select current_setting('test.actor',true)::uuid $$;
create type public.app_role as enum ('admin');
create function public.has_role_jwt(public.app_role) returns boolean language sql stable
  as $$ select current_setting('test.admin',true)='yes' $$;
create table public.unified_tags(id uuid primary key,name text,slug text,status text,
  merged_into_id uuid,is_sensitive boolean,is_adult boolean);
create table public.unified_tag_assignments(tag_id uuid,entity_id uuid,entity_type text);
create table public.image_assets(id uuid primary key,thumbnail_url text,optimized_url text,url text,
  alt_text text,attribution text,license text,access_level text,status text,is_flagged boolean);
create table public.image_asset_links(asset_id uuid,entity_type text,entity_id uuid);
create table public.cms_media(id uuid primary key,storage_path text,alt_text jsonb,attribution text,
  license text,access_level text,storage_bucket text,mime_type text);
create table public.cms_media_attachments(media_id uuid,source_table text,source_id uuid);
create table public.venues(id uuid primary key,safety_gated boolean);
create table public.events(id uuid primary key,safety_gated boolean);
create table public.organizations(id uuid primary key,safety_gated boolean);
\ir ../../migrations/99991797924552_media_folder_quick_share.sql

insert into auth.users values ('00000000-0000-0000-0000-000000000001');
insert into public.unified_tags values
  ('00000000-0000-0000-0000-000000000002','Community','community','active',null,false,false);
insert into public.image_assets(id,thumbnail_url,alt_text,access_level,status) values
  ('00000000-0000-0000-0000-000000000003','https://img.queer.guide/thumb/public.webp','Public','public','active'),
  ('00000000-0000-0000-0000-000000000004','https://img.queer.guide/thumb/internal.webp','Internal','internal','active'),
  ('00000000-0000-0000-0000-000000000005','https://img.queer.guide/thumb/gated.webp','Gated','public','active'),
  ('00000000-0000-0000-0000-000000000006','https://img.queer.guide/private/user-photos/anything','Private','public','active');
insert into public.venues values ('00000000-0000-0000-0000-000000000010',true);
insert into public.image_asset_links values
  ('00000000-0000-0000-0000-000000000005','venue','00000000-0000-0000-0000-000000000010');
insert into public.unified_tag_assignments select '00000000-0000-0000-0000-000000000002',id,'image_asset'
  from public.image_assets;
insert into public.cms_media(id,storage_path,alt_text,access_level,storage_bucket,mime_type) values
  ('00000000-0000-0000-0000-000000000011','public/example.webp','{"en":"Library picture"}','public','cms-media','image/webp');
insert into public.unified_tag_assignments values
  ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000011','cms_media');

select set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$
declare share jsonb;
begin
  begin
    perform public.create_media_folder_quick_share('community',3);
    raise exception 'Non-admin created a share';
  exception when insufficient_privilege then null;
  end;
  perform set_config('test.admin','yes',true);
  begin
    perform public.create_media_folder_quick_share('community',4);
    raise exception 'Unsupported expiry accepted';
  exception when invalid_parameter_value then null;
  end;
  share:=public.create_media_folder_quick_share('community',3);
  assert (share->>'expires_at')::timestamptz=now()+interval '3 hours';
  perform set_config('test.token',share->>'token',true);
end $$;

set local role anon;
do $$
declare page jsonb;
begin
  assert not has_table_privilege(current_user,'public.media_folder_quick_shares','select');
  assert not has_function_privilege(current_user,'public.create_media_folder_quick_share(text,integer)','execute');
  page:=public.read_media_folder_quick_share(current_setting('test.token'));
  assert page->>'name'='Community';
  assert jsonb_array_length(page->'pictures')=2;
  assert page->'pictures'->0->>'alt'='Public';
  assert page->'pictures'->1->>'alt'='Library picture';
  assert public.read_media_folder_quick_share(repeat('0',64)) is null;
end $$;
reset role;
update public.media_folder_quick_shares set expires_at=now();
set local role anon;
do $$
begin
  assert public.read_media_folder_quick_share(current_setting('test.token')) is null;
end $$;
rollback;
