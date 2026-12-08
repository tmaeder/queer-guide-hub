-- When a member was last online is theirs to share, not a column a stranger reads.
--
-- profiles.last_seen_at and profiles.last_active_at were in BOTH column allowlists
-- (anon 20260816120000, authenticated 20510101100000), so any visitor could read
-- `GET /rest/v1/profiles?select=user_id,last_seen_at` for every public profile, and
-- any signed-in member for every profile RLS shows them. That sidesteps the opt-in
-- presence controls (presence_visibility: global_dot / to_friends), which gate the
-- online dot through get_online_members / get_online_friends. Measured before this
-- change: the one public non-test profile had global_dot off and a last_seen_at on
-- the row anyway.
--
-- Readers checked before revoking:
--   * src/hooks/useUserDirectoryQuery.ts projected last_active_at (never rendered)
--     and ordered by it for "Last active". Both are removed in the same change.
--   * profile_status_v (security_invoker) selected both columns; its only reader,
--     usePublicStatus, never asks for them. An invoker view needs privilege on every
--     column in its body, so the view is rebuilt without them.
--   * Owner reads go through get_my_profile(), admin reads through the admin_* definer
--     RPCs, intimate discovery reads intimate_profiles.last_active_at (a different
--     table). None of these is affected.
--
-- profiles_column_exposure() carries the third copy of both allowlists; it is patched
-- so a later re-grant of either column is reported as drift.

revoke select (last_seen_at, last_active_at) on public.profiles from anon, authenticated;

drop view if exists public.profile_status_v;
create view public.profile_status_v
with (security_invoker = true) as
select user_id,
       display_name,
       username,
       avatar_url,
       case when dnd_until is not null and dnd_until > now() then null::text else status_emoji end as status_emoji,
       case when dnd_until is not null and dnd_until > now() then null::text else status_text end as status_text,
       status_expires_at,
       availability_tags,
       (dnd_until is not null and dnd_until > now()) as dnd_active,
       travel_mode
  from public.profiles p
 where coalesce((presence_visibility ->> 'in_directory')::boolean, false) = true
   and (status_expires_at is null or status_expires_at > now());

-- A recreated relation picks up this schema's default privileges; set the grants
-- explicitly instead of trusting them.
revoke all on public.profile_status_v from public, anon, authenticated;
grant select on public.profile_status_v to anon, authenticated, service_role;

do $patch$
declare
  v_src text := pg_get_functiondef('public.profiles_column_exposure()'::regprocedure);
  v_auth_old text := $s$'is_business','last_active_at','last_seen_at','location','presence_visibility',$s$;
  v_auth_new text := $s$'is_business','location','presence_visibility',$s$;
  v_anon_old text := $s$'created_at','last_active_at',
          'last_seen_at','status_emoji'$s$;
  v_anon_new text := $s$'created_at',
          'status_emoji'$s$;
begin
  if (length(v_src) - length(replace(v_src, v_auth_old, ''))) / length(v_auth_old) <> 1
     or (length(v_src) - length(replace(v_src, v_anon_old, ''))) / length(v_anon_old) <> 1 then
    raise exception 'profiles_column_exposure() no longer has the expected allowlist text';
  end if;
  execute replace(replace(v_src, v_auth_old, v_auth_new), v_anon_old, v_anon_new);
end
$patch$;

do $verify$
declare
  v_bad text;
  -- `db push` logs in as cli_login_postgres and then SET ROLE postgres; RESET ROLE
  -- would drop back to the login role, which has no USAGE on public. Restore the
  -- role we started with instead.
  v_role text := current_user;
begin
  select string_agg(r || '.' || c, ', ') into v_bad
    from unnest(array['anon','authenticated']) r
   cross join unnest(array['last_seen_at','last_active_at']) c
   where has_column_privilege(r, 'public.profiles'::regclass, c, 'SELECT');
  if v_bad is not null then
    raise exception 'P1 failed: still readable: %', v_bad;
  end if;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profile_status_v'
                and column_name in ('last_seen_at','last_active_at')) then
    raise exception 'P2 failed: profile_status_v still exposes activity timestamps';
  end if;

  if coalesce((select option_value from pg_options_to_table(
       (select reloptions from pg_class where oid = 'public.profile_status_v'::regclass))
       where option_name = 'security_invoker'), 'false') not in ('true','on','1') then
    raise exception 'P3 failed: profile_status_v lost security_invoker';
  end if;

  if not has_table_privilege('anon', 'public.profile_status_v', 'SELECT')
     or not has_table_privilege('authenticated', 'public.profile_status_v', 'SELECT') then
    raise exception 'P4 failed: profile_status_v not readable by its callers';
  end if;

  if position('last_seen_at' in pg_get_functiondef('public.profiles_column_exposure()'::regprocedure)) > 0 then
    raise exception 'P5 failed: profiles_column_exposure() still allowlists last_seen_at';
  end if;

  -- The view must still work for the roles that read it.
  set local role anon;
  perform user_id, status_emoji, dnd_active, travel_mode from public.profile_status_v limit 1;
  perform user_id, display_name, avatar_url, bio, location, website, user_mode,
          is_business, verified_identity, created_at
     from public.profiles order by created_at desc limit 1;
  execute format('set local role %I', v_role);

  if exists (select 1 from public.profiles_column_exposure()) then
    raise exception 'P6 failed: profiles_column_exposure() reports drift: %',
      (select string_agg(object_name || ' ' || grantee, ', ') from public.profiles_column_exposure());
  end if;
end
$verify$;
