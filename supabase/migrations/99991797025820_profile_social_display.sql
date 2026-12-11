-- Profile: the member chooses WHAT their profile shows about friends and
-- groups, separately from WHO may see it.
--
-- Until now one setting, privacy_settings.social_visibility, decided who sees
-- the "N friends · N groups" line, and nothing let a member hide their groups:
--   * get_user_social_counts gated the friend count on social_visibility;
--   * the groups count was a direct group_memberships count from the browser,
--     gated only by a client-side check;
--   * get_user_groups returned every public group a member is in to anyone,
--     ignoring profile_visibility, social_visibility and blocks.
--
-- Two new privacy_settings keys say what is shown (owners already write the
-- privacy_settings column; no grant changes):
--   friends_display  'list' | 'count' | 'hidden'  default 'count'
--   groups_display   'list' | 'count' | 'hidden'  default 'list'
-- The defaults reproduce today's behaviour.
--
-- A friend list names OTHER people, and showing that two members are friends
-- can out the friend. So get_user_friends lists a friend only when that friend
-- would let this viewer see their own friends: their profile_visibility,
-- social_visibility and friends_display <> 'hidden' all allow it (the same gate
-- applied to the friend), and nobody involved has blocked anyone. A friend who
-- keeps their connections private is left out of everyone else's list; the
-- count still includes them.
--
-- social_visibility still decides who sees any of it.
--
-- One gate, api_private.profile_social_access, is used by both RPCs so the
-- counts and the group list cannot disagree about who may see them.
--
-- Not covered here: group_memberships RLS still lets anyone list the members of
-- a public group. Tightening it would break group member lists; this change
-- controls what the PROFILE shows.

-- ── 1. The shared gate ──────────────────────────────────────────────────────
create or replace function api_private.profile_social_access(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer   uuid := auth.uid();
  v_ps       jsonb;
  v_profile  text;
  v_social   text;
  v_is_owner boolean;
  v_is_admin boolean;
  v_friend   boolean := false;
  v_fd       text;
  v_gd       text;
begin
  if p_user_id is null then
    return null;
  end if;

  select coalesce(p.privacy_settings, '{}'::jsonb)
    into v_ps
    from public.profiles p
   where p.user_id = p_user_id;

  if not found then
    return null;
  end if;

  v_is_owner := v_viewer is not null and v_viewer = p_user_id;
  v_is_admin := public.has_role_jwt('admin'::public.app_role);

  v_fd := v_ps ->> 'friends_display';
  if v_fd is null or v_fd not in ('list', 'count', 'hidden') then v_fd := 'count'; end if;
  v_gd := v_ps ->> 'groups_display';
  if v_gd is null or v_gd not in ('list', 'count', 'hidden') then v_gd := 'list'; end if;

  if v_is_owner or v_is_admin then
    -- The owner always sees their own; the display settings are reported so the
    -- client can preview what others see.
    return jsonb_build_object('full', true,
      'friends_display', v_fd, 'groups_display', v_gd);
  end if;

  -- Block in either direction hides everything (same as get_public_profile_safe).
  if v_viewer is not null
     and exists (
       select 1 from public.user_relationships ur
        where ur.relationship_type = 'block'
          and ((ur.user_id = p_user_id and ur.target_user_id = v_viewer)
            or (ur.user_id = v_viewer and ur.target_user_id = p_user_id))
     ) then
    return null;
  end if;

  if v_viewer is not null then
    v_friend := public.are_friends(v_viewer, p_user_id);
  end if;

  -- Whole-profile visibility first.
  v_profile := coalesce(v_ps ->> 'profile_visibility', 'public');
  if v_profile = 'false' then v_profile := 'private'; end if;
  if v_profile = 'true'  then v_profile := 'public';  end if;

  if v_profile = 'private'
     or (v_profile = 'community' and v_viewer is null)
     or (v_profile = 'friends' and not v_friend) then
    return null;
  end if;

  -- Then who may see friends and groups.
  v_social := public.resolve_profile_field_visibility(
    v_ps, 'social_visibility', 'social_public', 'community');

  if not (v_social = 'public'
          or (v_social = 'community' and v_viewer is not null)
          or (v_social = 'friends' and v_friend)) then
    return null;
  end if;

  return jsonb_build_object('full', false,
    'friends_display', v_fd, 'groups_display', v_gd);
end;
$function$;

comment on function api_private.profile_social_access(uuid) is
  'Who may see a member''s friends/groups on their profile, and what the member '
  'chose to show (friends_display, groups_display). NULL = nothing. Shared by '
  'get_user_social_counts and get_user_groups.';

revoke all on function api_private.profile_social_access(uuid) from public, anon, authenticated;
grant execute on function api_private.profile_social_access(uuid) to service_role;

-- ── 2. Counts: friends + groups, each honouring its display setting ─────────
create or replace function public.get_user_social_counts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer  uuid := auth.uid();
  v_access  jsonb;
  v_full    boolean;
  v_fd      text;
  v_gd      text;
  v_friends integer;
  v_mutual  integer;
  v_groups  integer;
begin
  v_access := api_private.profile_social_access(p_user_id);
  if v_access is null then
    return null;
  end if;

  v_full := (v_access ->> 'full')::boolean;
  v_fd   := v_access ->> 'friends_display';
  v_gd   := v_access ->> 'groups_display';

  if v_full or v_fd <> 'hidden' then
    with owner_friends as (
      select case when ur.user_id = p_user_id then ur.target_user_id else ur.user_id end as friend_id
        from public.user_relationships ur
       where ur.relationship_type = 'friend'
         and ur.status = 'accepted'
         and (ur.user_id = p_user_id or ur.target_user_id = p_user_id)
    ),
    visible_friends as (
      select distinct f.friend_id
        from owner_friends f
       where not exists (
         select 1 from public.user_relationships b
          where b.relationship_type = 'block'
            and ((b.user_id = p_user_id and b.target_user_id = f.friend_id)
              or (b.user_id = f.friend_id and b.target_user_id = p_user_id))
       )
    )
    select count(*)::int,
           case
             when v_viewer is null or v_viewer = p_user_id then null
             else count(*) filter (
               where vf.friend_id <> v_viewer
                 and public.are_friends(v_viewer, vf.friend_id)
             )::int
           end
      into v_friends, v_mutual
      from visible_friends vf;
  end if;

  if v_full or v_gd <> 'hidden' then
    -- Same group filter as get_user_groups: public groups, or the viewer's own
    -- or shared groups.
    select count(*)::int
      into v_groups
      from public.group_memberships gm
      join public.community_groups g on g.id = gm.group_id
     where gm.user_id = p_user_id
       and (
         g.is_private = false
         or p_user_id = v_viewer
         or exists (
           select 1 from public.group_memberships me
            where me.group_id = g.id and me.user_id = v_viewer
         )
       );
  end if;

  return jsonb_build_object(
    'friends', v_friends,
    'mutual', v_mutual,
    'groups', v_groups,
    'friends_display', v_fd,
    'groups_display', v_gd);
end;
$function$;

comment on function public.get_user_social_counts(uuid) is
  'Friend, mutual-friend and group counts for the profile, plus the member''s '
  'friends_display / groups_display choice. Counts only, never ids. Gated by '
  'block, profile_visibility and social_visibility (NULL when the viewer may '
  'not see them); a count the member hid is NULL.';

revoke all on function public.get_user_social_counts(uuid) from public;
grant execute on function public.get_user_social_counts(uuid) to anon, authenticated, service_role;

-- ── 3. Group list: only when the member chose to list their groups ──────────
-- The public wrapper public.get_user_groups (invoker) calls this; same
-- signature and return type, so the wrapper and its grants are untouched.
create or replace function api_private.get_user_groups(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_access jsonb := api_private.profile_social_access(p_user_id);
begin
  if v_access is null then
    return '[]'::jsonb;
  end if;
  if not (v_access ->> 'full')::boolean
     and v_access ->> 'groups_display' <> 'list' then
    return '[]'::jsonb;
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',          g.id,
      'name',        g.name,
      'description', left(coalesce(g.description,''), 200),
      'imageUrl',    g.image_url,
      'isPrivate',   g.is_private,
      'memberCount', g.member_count,
      'tags',        to_jsonb(g.tags),
      'role',        gm.role,
      'joinedAt',    gm.joined_at
    ) order by gm.joined_at desc), '[]'::jsonb)
    from public.group_memberships gm
    join public.community_groups g on g.id = gm.group_id
    where gm.user_id = p_user_id
      and (
        g.is_private = false
        or p_user_id = auth.uid()
        or exists (
          select 1 from public.group_memberships me
          where me.group_id = g.id and me.user_id = auth.uid()
        )
      )
  );
end;
$function$;

-- ── 4. Friend list: only when the member lists friends, and only friends who
--       let this viewer see their own connections ─────────────────────────────
create or replace function public.get_user_friends(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer uuid := auth.uid();
  v_access jsonb;
  v_full   boolean;
begin
  v_access := api_private.profile_social_access(p_user_id);
  if v_access is null then
    return '[]'::jsonb;
  end if;
  v_full := (v_access ->> 'full')::boolean;
  if not v_full and v_access ->> 'friends_display' <> 'list' then
    return '[]'::jsonb;
  end if;

  return (
    with owner_friends as (
      select distinct
             case when ur.user_id = p_user_id then ur.target_user_id else ur.user_id end as friend_id
        from public.user_relationships ur
       where ur.relationship_type = 'friend'
         and ur.status = 'accepted'
         and (ur.user_id = p_user_id or ur.target_user_id = p_user_id)
    ),
    listed as (
      select f.friend_id
        from owner_friends f
       where not exists (
               select 1 from public.user_relationships b
                where b.relationship_type = 'block'
                  and ((b.user_id = p_user_id and b.target_user_id = f.friend_id)
                    or (b.user_id = f.friend_id and b.target_user_id = p_user_id))
             )
         and not api_private.test_account_hidden(f.friend_id)
         -- Viewer and friend have not blocked each other.
         and (v_viewer is null
              or v_viewer = f.friend_id
              or not exists (
                select 1 from public.user_relationships b
                 where b.relationship_type = 'block'
                   and ((b.user_id = v_viewer and b.target_user_id = f.friend_id)
                     or (b.user_id = f.friend_id and b.target_user_id = v_viewer))
              ))
         -- The friend's consent: they would let this viewer see their own
         -- friends. The owner viewing their own list sees everyone.
         and (v_viewer = p_user_id
              or coalesce(
                   api_private.profile_social_access(f.friend_id) ->> 'friends_display',
                   'hidden') <> 'hidden')
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'user_id',      p.user_id,
             'display_name', p.display_name,
             'username',     p.username,
             'avatar_url',   p.avatar_url
           ) order by lower(coalesce(p.display_name, p.username, '')), p.user_id), '[]'::jsonb)
      from (
        select p.user_id, p.display_name, p.username, p.avatar_url
          from listed l
          join public.profiles p on p.user_id = l.friend_id
         order by lower(coalesce(p.display_name, p.username, '')), p.user_id
         limit 200
      ) p
  );
end;
$function$;

comment on function public.get_user_friends(uuid) is
  'Friends shown on a member''s profile: empty unless the viewer may see the '
  'member''s friends and the member lists them. Lists only friends who would '
  'let this viewer see their own friends (consent), never blocked or hidden '
  'test accounts. Up to 200, by name.';

revoke all on function public.get_user_friends(uuid) from public;
grant execute on function public.get_user_friends(uuid) to anon, authenticated, service_role;

-- ── 4. Postconditions ───────────────────────────────────────────────────────
do $verify$
declare
  v_src text;
begin
  -- Both RPCs route through the gate.
  v_src := regexp_replace(pg_get_functiondef('public.get_user_social_counts(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('api_private.profile_social_access' in v_src) = 0 then
    raise exception 'get_user_social_counts must use api_private.profile_social_access';
  end if;
  v_src := regexp_replace(pg_get_functiondef('api_private.get_user_groups(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('api_private.profile_social_access' in v_src) = 0
     or position('groups_display' in v_src) = 0 then
    raise exception 'get_user_groups must check profile_social_access and groups_display';
  end if;

  v_src := regexp_replace(pg_get_functiondef('public.get_user_friends(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('api_private.profile_social_access(f.friend_id)' in v_src) = 0 then
    raise exception 'get_user_friends must check each friend''s own consent';
  end if;

  -- All stay SECURITY DEFINER (they read rows RLS would hide).
  if exists (
    select 1 from pg_proc
     where oid in ('api_private.profile_social_access(uuid)'::regprocedure,
                   'public.get_user_social_counts(uuid)'::regprocedure,
                   'api_private.get_user_groups(uuid)'::regprocedure,
                   'public.get_user_friends(uuid)'::regprocedure)
       and not prosecdef
  ) then
    raise exception 'profile social functions must be SECURITY DEFINER';
  end if;

  -- The gate is not callable from the browser.
  if has_function_privilege('anon', 'api_private.profile_social_access(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api_private.profile_social_access(uuid)', 'EXECUTE') then
    raise exception 'api_private.profile_social_access must not be executable by browser roles';
  end if;

  -- The public groups entry point is still reachable by anon and members.
  if not has_function_privilege('anon', 'public.get_user_groups(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_user_groups(uuid)', 'EXECUTE') then
    raise exception 'public.get_user_groups lost its browser grants';
  end if;

  -- Unknown user: nothing.
  if public.get_user_social_counts('00000000-0000-0000-0000-000000000000'::uuid) is not null then
    raise exception 'get_user_social_counts must return NULL for an unknown user';
  end if;
  if api_private.get_user_groups('00000000-0000-0000-0000-000000000000'::uuid) <> '[]'::jsonb then
    raise exception 'get_user_groups must return [] for an unknown user';
  end if;
  if public.get_user_friends('00000000-0000-0000-0000-000000000000'::uuid) <> '[]'::jsonb then
    raise exception 'get_user_friends must return [] for an unknown user';
  end if;
end
$verify$;
