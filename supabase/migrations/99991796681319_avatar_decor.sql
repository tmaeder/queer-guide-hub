-- avatar_decor: what may be drawn around a member's avatar for the current viewer.
--
-- Design: docs/plans/2026-12-07-avatar-flags-hanky-design.md.
--
-- flags      the member's identity_flags, only when they opted in with
--            privacy_settings.flags_on_avatar = true AND the viewer passes both
--            profile_visibility and flags_visibility (same tiers as
--            get_public_profile_safe). Otherwise '{}'.
-- show_hanky true when the member opted in with intimate_profiles.hanky_on_avatar
--            (their intimate profile opted in and approved) AND the viewer is an
--            eligible intimate member (api_private.is_intimate_eligible, the same
--            predicate RLS intimate_profiles_read uses). The opt-in lives on
--            intimate_profiles, not profiles.privacy_settings: privacy_settings is
--            readable by every signed-in member, so a flag there would tell all of
--            them who wears a hanky code. The client still reads user_hanky_signals
--            directly, so RLS user_hanky_signals_members_read decides which colour
--            the viewer may see.
--
-- A block in either direction returns no row. At most 100 ids are read.
-- Rendered at view time only; nothing here is ever written into avatar_url.

alter table public.intimate_profiles
  add column if not exists hanky_on_avatar boolean not null default false;

comment on column public.intimate_profiles.hanky_on_avatar is
  'Wearer allows their hanky pocket pin on their avatar (avatar_decor). Off by default. Lives here, not in profiles.privacy_settings, because privacy_settings is readable by every signed-in member.';

create or replace function public.avatar_decor(p_user_ids uuid[])
returns table (user_id uuid, flags text[], show_hanky boolean)
language sql
stable
security definer
set search_path to ''
as $function$
  with viewer as (
    select auth.uid() as id
  ),
  target as (
    select pr.user_id,
           coalesce(pr.identity_flags, '{}'::text[]) as flags,
           coalesce(pr.privacy_settings, '{}'::jsonb) as ps
      from public.profiles pr
     where pr.user_id = any ((p_user_ids)[1:100])
  ),
  gated as (
    select t.user_id,
           t.flags,
           t.ps,
           v.id as viewer,
           (v.id is not null and v.id = t.user_id) as is_owner,
           (v.id is not null and v.id <> t.user_id
              and public.are_friends(v.id, t.user_id)) as is_friend,
           case coalesce(t.ps ->> 'profile_visibility', 'public')
             when 'false' then 'private'
             when 'true' then 'public'
             else coalesce(t.ps ->> 'profile_visibility', 'public')
           end as profile_vis,
           public.resolve_profile_field_visibility(
             t.ps, 'flags_visibility', 'flags_public', 'public') as flags_vis
      from target t
      cross join viewer v
     where not exists (
       select 1
         from public.user_relationships ur
        where v.id is not null
          and ur.relationship_type = 'block'
          and ((ur.user_id = t.user_id and ur.target_user_id = v.id)
            or (ur.user_id = v.id and ur.target_user_id = t.user_id))
     )
  )
  select g.user_id,
         case
           when g.ps -> 'flags_on_avatar' = 'true'::jsonb
            and (g.is_owner
                 or ((g.profile_vis = 'public'
                      or (g.profile_vis = 'community' and g.viewer is not null)
                      or (g.profile_vis = 'friends' and g.is_friend))
                     and (g.flags_vis = 'public'
                      or (g.flags_vis = 'community' and g.viewer is not null)
                      or (g.flags_vis = 'friends' and g.is_friend))))
           then g.flags
           else '{}'::text[]
         end,
         coalesce(
           g.viewer is not null
           and api_private.is_intimate_eligible(g.viewer)
           and exists (
             select 1 from public.intimate_profiles ip
              where ip.id = g.user_id
                and ip.hanky_on_avatar
                and ip.opted_in_at is not null
                and ip.moderation_status = 'approved'),
           false)
    from gated g;
$function$;

comment on function public.avatar_decor(uuid[]) is
  'Flags and hanky-pin permission for avatars, per viewer. Opt-in only '
  '(privacy_settings.flags_on_avatar / intimate_profiles.hanky_on_avatar). Never written into avatar_url.';

revoke all on function public.avatar_decor(uuid[]) from public;
grant execute on function public.avatar_decor(uuid[]) to anon, authenticated, service_role;

do $verify$
begin
  if not (select p.prosecdef from pg_proc p
           where p.oid = 'public.avatar_decor(uuid[])'::regprocedure) then
    raise exception 'avatar_decor must be SECURITY DEFINER';
  end if;

  if exists (select 1 from public.avatar_decor(
               array['00000000-0000-0000-0000-000000000000'::uuid])) then
    raise exception 'avatar_decor must return no row for an unknown user';
  end if;
end
$verify$;
