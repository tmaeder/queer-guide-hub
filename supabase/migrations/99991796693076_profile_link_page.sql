-- Profile link page (kinktree-style features on member profiles):
--   1. profile_pages: opt-in public link page, profile colour, featured events.
--   2. profile_stats_daily: owner-only view, QR-scan and link-click counts.
--   3. username_aliases: up to 3 extra @handles per member.
--
-- Public page: off by default. When a member turns it on, /u/:handle shows a
-- signed-out visitor their name, avatar, bio, pronouns/flags if those are
-- public, links set to Public, and the events they featured. Nothing else.
-- A private profile never gets a public page, whatever the flag says.

-- 1. profile_pages ---------------------------------------------------------
create table if not exists public.profile_pages (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_page boolean not null default false,
  theme text check (theme in ('pink', 'blue', 'green', 'yellow')),
  event_ids uuid[] not null default '{}' check (cardinality(event_ids) <= 5),
  updated_at timestamptz not null default now()
);

alter table public.profile_pages enable row level security;

drop policy if exists profile_pages_owner_select on public.profile_pages;
create policy profile_pages_owner_select on public.profile_pages
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists profile_pages_owner_insert on public.profile_pages;
create policy profile_pages_owner_insert on public.profile_pages
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists profile_pages_owner_update on public.profile_pages;
create policy profile_pages_owner_update on public.profile_pages
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.profile_pages from anon, authenticated;
grant select, insert, update on public.profile_pages to authenticated;

-- 3. username_aliases (before resolve, which reads it) ----------------------
create table if not exists public.username_aliases (
  alias text primary key,
  alias_key text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists username_aliases_user_idx on public.username_aliases (user_id);

alter table public.username_aliases enable row level security;
drop policy if exists username_aliases_owner_select on public.username_aliases;
create policy username_aliases_owner_select on public.username_aliases
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.username_aliases from anon, authenticated;
grant select on public.username_aliases to authenticated;

-- A username may not take another member's alias (same lookalike key rule).
create or replace function public.username_available_for(candidate text, p_exclude uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  WITH c AS (
    SELECT lower(trim(candidate)) AS u,
           replace(replace(lower(trim(candidate)), '.', ''), '_', '') AS k
  )
  SELECT
    u ~ '^[a-z][a-z0-9._]{1,18}[a-z0-9]$'
    AND u !~ '[._]{2}'
    AND NOT EXISTS (SELECT 1 FROM reserved_usernames r, c WHERE r.name = c.k)
    AND NOT EXISTS (
      SELECT 1 FROM profiles p, c
      WHERE p.username_key = c.k
        AND (p_exclude IS NULL OR p.user_id <> p_exclude)
    )
    AND NOT EXISTS (
      SELECT 1 FROM username_redirects ur, c
      WHERE lower(ur.old_username) = c.u AND ur.expires_at > now()
        AND (p_exclude IS NULL OR ur.user_id <> p_exclude)
    )
    AND NOT EXISTS (
      SELECT 1 FROM username_aliases a, c
      WHERE a.alias_key = c.k
        AND (p_exclude IS NULL OR a.user_id <> p_exclude)
    )
  FROM c;
$function$;

create or replace function api_private.add_username_alias(p_alias text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_alias text := lower(btrim(coalesce(p_alias, ''), ' @'));
  v_key text := replace(replace(v_alias, '.', ''), '_', '');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;
  if (select count(*) from public.username_aliases where user_id = v_uid) >= 3 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  if exists (select 1 from public.profiles where user_id = v_uid and username_key = v_key)
     or not public.username_available_for(v_alias, v_uid)
     or exists (select 1 from public.username_aliases where alias_key = v_key) then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  insert into public.username_aliases (alias, alias_key, user_id) values (v_alias, v_key, v_uid);
  return jsonb_build_object('ok', true, 'alias', v_alias);
end;
$function$;

create or replace function api_private.remove_username_alias(p_alias text)
returns boolean
language sql
security definer
set search_path to ''
as $function$
  with d as (
    delete from public.username_aliases
    where user_id = auth.uid() and alias = lower(btrim(coalesce(p_alias, ''), ' @'))
    returning 1
  )
  select exists (select 1 from d);
$function$;

create or replace function public.add_username_alias(p_alias text)
returns jsonb language sql set search_path to ''
as $function$select api_private.add_username_alias(p_alias => $1)$function$;
create or replace function public.remove_username_alias(p_alias text)
returns boolean language sql set search_path to ''
as $function$select api_private.remove_username_alias(p_alias => $1)$function$;

-- Shared handle lookup: username, then alias, then an unexpired rename.
create or replace function api_private.user_id_for_handle(p_handle text)
returns uuid
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce(
    (select p.user_id from public.profiles p where p.username = p_handle),
    (select a.user_id from public.username_aliases a where a.alias = p_handle),
    (select r.user_id from public.username_redirects r
      where r.old_username = p_handle and r.expires_at > now())
  );
$function$;

create or replace function api_private.resolve_username(p_username text)
returns uuid
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  viewer uuid := auth.uid();
  handle text := lower(btrim(coalesce(p_username, ''), ' @'));
  target uuid;
  test_account boolean;
begin
  if viewer is null or handle = '' then
    return null;
  end if;

  target := api_private.user_id_for_handle(handle);
  if target is null or target = viewer then
    return target;
  end if;

  select p.is_test_account into test_account from public.profiles p where p.user_id = target;
  if coalesce(test_account, false) and not api_private.viewer_sees_test_accounts() then
    return null;
  end if;

  if not public.has_role_jwt('admin'::public.app_role) and exists (
    select 1 from public.user_relationships ur
    where ur.relationship_type = 'block'
      and ur.status = 'accepted'
      and ((ur.user_id = target and ur.target_user_id = viewer)
        or (ur.user_id = viewer and ur.target_user_id = target))
  ) then
    return null;
  end if;

  return target;
end;
$function$;

-- Public link page --------------------------------------------------------
create or replace function api_private.get_public_link_page(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  viewer uuid := auth.uid();
  handle text := lower(btrim(coalesce(p_username, ''), ' @'));
  target uuid;
  prof record;
  page record;
  ps jsonb;
  v_out jsonb;
begin
  if handle = '' then
    return null;
  end if;
  target := api_private.user_id_for_handle(handle);
  if target is null then
    return null;
  end if;

  select * into page from public.profile_pages where user_id = target and public_page;
  if not found then
    return null;
  end if;
  select * into prof from public.profiles where user_id = target;
  if not found or prof.is_test_account or prof.username is null then
    return null;
  end if;
  ps := coalesce(prof.privacy_settings, '{}'::jsonb);
  if coalesce(ps ->> 'profile_visibility', 'public') in ('private', 'false') then
    return null;
  end if;
  if viewer is not null and exists (
    select 1 from public.user_relationships ur
    where ur.relationship_type = 'block' and ur.status = 'accepted'
      and ((ur.user_id = target and ur.target_user_id = viewer)
        or (ur.user_id = viewer and ur.target_user_id = target))
  ) then
    return null;
  end if;

  v_out := jsonb_build_object(
    'user_id', prof.user_id,
    'username', prof.username,
    'avatar_url', prof.avatar_url,
    'avatar_config', prof.avatar_config,
    'bio', prof.bio,
    'theme', page.theme,
    'event_ids', to_jsonb(page.event_ids),
    'links', (
      select coalesce(jsonb_agg(elem), '[]'::jsonb)
      from jsonb_array_elements(coalesce(prof.social_accounts, '[]'::jsonb)) elem
      where coalesce(elem ->> 'visibility', 'public') = 'public'
    )
  );
  if public.resolve_profile_field_visibility(ps, 'pronouns_visibility', 'pronouns_public', 'public') = 'public' then
    v_v_out := v_out || jsonb_build_object('pronouns', prof.pronouns);
  end if;
  if public.resolve_profile_field_visibility(ps, 'flags_visibility', 'flags_public', 'public') = 'public' then
    v_v_out := v_out || jsonb_build_object('identity_flags', to_jsonb(coalesce(prof.identity_flags, '{}'::text[])));
  end if;
  return v_out;
end;
$function$;

create or replace function public.get_public_link_page(p_username text)
returns jsonb language sql stable set search_path to ''
as $function$select api_private.get_public_link_page(p_username => $1)$function$;

-- Theme and featured events for the member profile page: theme for anyone
-- who can see the profile, events under the same rule (the events themselves
-- still pass events RLS, so safety-gated ones vanish for signed-out readers).
create or replace function api_private.get_profile_page(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  page record;
  card jsonb;
begin
  select * into page from public.profile_pages where user_id = p_user_id;
  if not found then
    return null;
  end if;
  if auth.uid() = p_user_id then
    return to_jsonb(page);
  end if;
  card := api_private.get_public_profile_safe(target_user_id => p_user_id);
  if card is null or coalesce((card ->> 'locked')::boolean, false) then
    return null;
  end if;
  return jsonb_build_object('theme', page.theme, 'event_ids', to_jsonb(page.event_ids));
end;
$function$;

create or replace function public.get_profile_page(p_user_id uuid)
returns jsonb language sql stable set search_path to ''
as $function$select api_private.get_profile_page(p_user_id => $1)$function$;

-- 2. Stats -----------------------------------------------------------------
create table if not exists public.profile_stats_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  kind text not null check (kind in ('view', 'qr', 'link')),
  target text not null default '',
  hits integer not null default 0,
  primary key (user_id, day, kind, target)
);
alter table public.profile_stats_daily enable row level security;
revoke all on public.profile_stats_daily from anon, authenticated;

-- ponytail: no rate limit, anyone can inflate a member's counts; add a
-- per-viewer dedupe table if counts start to matter.
create or replace function api_private.record_profile_hit(p_user_id uuid, p_kind text, p_target text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_target text := case when p_kind = 'link' then left(coalesce(p_target, ''), 500) else '' end;
begin
  if p_user_id is null or auth.uid() = p_user_id or p_kind not in ('view', 'qr', 'link') then
    return;
  end if;
  if p_kind = 'link' and not exists (
    select 1 from public.profiles p,
      jsonb_array_elements(coalesce(p.social_accounts, '[]'::jsonb)) elem
    where p.user_id = p_user_id and elem ->> 'url' = v_target
  ) then
    return;
  end if;
  if p_kind in ('view', 'qr') and not exists (select 1 from public.profiles where user_id = p_user_id) then
    return;
  end if;
  insert into public.profile_stats_daily (user_id, day, kind, target, hits)
  values (p_user_id, current_date, p_kind, v_target, 1)
  on conflict (user_id, day, kind, target)
  do update set hits = public.profile_stats_daily.hits + 1;
end;
$function$;

create or replace function public.record_profile_hit(p_user_id uuid, p_kind text, p_target text default '')
returns void language sql set search_path to ''
as $function$select api_private.record_profile_hit(p_user_id => $1, p_kind => $2, p_target => $3)$function$;

create or replace function api_private.get_my_profile_stats(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with s as (
    select * from public.profile_stats_daily
    where user_id = auth.uid()
      and day > current_date - least(greatest(coalesce(p_days, 30), 1), 365)
  )
  select jsonb_build_object(
    'views', coalesce((select sum(hits) from s where kind = 'view'), 0),
    'qr_scans', coalesce((select sum(hits) from s where kind = 'qr'), 0),
    'link_clicks', coalesce((select sum(hits) from s where kind = 'link'), 0),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'views', v) order by day)
      from (select day, sum(hits) v from s where kind = 'view' group by day) d
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('url', target, 'clicks', c) order by c desc)
      from (select target, sum(hits) c from s where kind = 'link' group by target) l
    ), '[]'::jsonb)
  );
$function$;

create or replace function public.get_my_profile_stats(p_days integer default 30)
returns jsonb language sql stable set search_path to ''
as $function$select api_private.get_my_profile_stats(p_days => $1)$function$;

-- Grants -------------------------------------------------------------------
revoke all on function api_private.add_username_alias(text) from public, anon;
revoke all on function api_private.remove_username_alias(text) from public, anon;
revoke all on function api_private.user_id_for_handle(text) from public, anon, authenticated;
revoke all on function api_private.get_public_link_page(text) from public;
revoke all on function api_private.get_profile_page(uuid) from public;
revoke all on function api_private.record_profile_hit(uuid, text, text) from public;
revoke all on function api_private.get_my_profile_stats(integer) from public, anon;
revoke all on function public.add_username_alias(text) from public, anon;
revoke all on function public.remove_username_alias(text) from public, anon;
revoke all on function public.get_public_link_page(text) from public;
revoke all on function public.get_profile_page(uuid) from public;
revoke all on function public.record_profile_hit(uuid, text, text) from public;
revoke all on function public.get_my_profile_stats(integer) from public, anon;

grant execute on function api_private.add_username_alias(text) to authenticated, service_role;
grant execute on function api_private.remove_username_alias(text) to authenticated, service_role;
grant execute on function api_private.user_id_for_handle(text) to service_role;
grant execute on function api_private.get_public_link_page(text) to anon, authenticated, service_role;
grant execute on function api_private.get_profile_page(uuid) to anon, authenticated, service_role;
grant execute on function api_private.record_profile_hit(uuid, text, text) to anon, authenticated, service_role;
grant execute on function api_private.get_my_profile_stats(integer) to authenticated, service_role;
grant execute on function public.add_username_alias(text) to authenticated, service_role;
grant execute on function public.remove_username_alias(text) to authenticated, service_role;
grant execute on function public.get_public_link_page(text) to anon, authenticated, service_role;
grant execute on function public.get_profile_page(uuid) to anon, authenticated, service_role;
grant execute on function public.record_profile_hit(uuid, text, text) to anon, authenticated, service_role;
grant execute on function public.get_my_profile_stats(integer) to authenticated, service_role;

do $verify$
begin
  if has_table_privilege('anon', 'public.profile_stats_daily', 'SELECT')
     or has_table_privilege('authenticated', 'public.profile_stats_daily', 'SELECT') then
    raise exception 'profile_stats_daily must only be read through get_my_profile_stats';
  end if;
  if has_table_privilege('anon', 'public.profile_pages', 'SELECT') then
    raise exception 'profile_pages must not be readable by anon';
  end if;
  if has_function_privilege('anon', 'public.resolve_username(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_my_profile_stats(integer)', 'EXECUTE') then
    raise exception 'members-only functions reached anon';
  end if;
  if not has_function_privilege('anon', 'public.get_public_link_page(text)', 'EXECUTE') then
    raise exception 'get_public_link_page must be callable signed out';
  end if;
end
$verify$;
