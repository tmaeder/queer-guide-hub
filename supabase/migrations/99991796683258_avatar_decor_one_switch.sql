-- avatar_decor: one switch for the flag ring and the hanky pin.
--
-- Design: docs/plans/2026-12-07-avatar-flags-hanky-design.md ("One switch").
--
-- 99991796681319 shipped two opt-ins: privacy_settings.flags_on_avatar (flag ring)
-- and intimate_profiles.hanky_on_avatar (hanky pin). The owner chose one switch,
-- privacy_settings.decorate_avatar (JSON boolean, absent = off), in Settings →
-- Privacy.
--
-- The hanky opt-in sat on intimate_profiles because privacy_settings is readable
-- by every signed-in member. decorate_avatar does not reopen that: it says only
-- "decorate my avatar", which is the same bit flags_on_avatar already exposed.
-- Whether the member wears a hanky code is still answered only by
-- intimate_profiles (owner and eligible members) and user_hanky_signals (its own
-- RLS). show_hanky requires the switch, an opted-in, approved intimate profile,
-- and the viewer to be the owner, or an eligible intimate member who passes the
-- member's profile_visibility (public/community; friends only for a friend;
-- private: nobody but the owner). The client still reads the colours under RLS.
--
-- Order matters: the carry-over reads hanky_on_avatar, so the column is dropped
-- after it.

-- (a) Carry existing settings over: either old switch on => decorate_avatar on.
update public.profiles p
   set privacy_settings = (coalesce(p.privacy_settings, '{}'::jsonb) - 'flags_on_avatar')
         || jsonb_build_object('decorate_avatar', true)
 where p.privacy_settings -> 'flags_on_avatar' = 'true'::jsonb
    or exists (select 1 from public.intimate_profiles ip
                where ip.id = p.user_id and ip.hanky_on_avatar);

update public.profiles
   set privacy_settings = privacy_settings - 'flags_on_avatar'
 where privacy_settings ? 'flags_on_avatar';

-- (b) The RPC, reading the one switch.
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
           when g.ps -> 'decorate_avatar' = 'true'::jsonb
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
           and g.ps -> 'decorate_avatar' = 'true'::jsonb
           and (g.is_owner
                or (api_private.is_intimate_eligible(g.viewer)
                    and (g.profile_vis = 'public'
                         or g.profile_vis = 'community'
                         or (g.profile_vis = 'friends' and g.is_friend))))
           and exists (
             select 1 from public.intimate_profiles ip
              where ip.id = g.user_id
                and ip.opted_in_at is not null
                and ip.moderation_status = 'approved'),
           false)
    from gated g;
$function$;

comment on function public.avatar_decor(uuid[]) is
  'Flags and hanky-pin permission for avatars, per viewer. One opt-in, '
  'privacy_settings.decorate_avatar. Hanky pin only for the owner, or an eligible '
  'viewer who passes profile_visibility, and an approved opted-in intimate '
  'profile. Never written into avatar_url.';

revoke all on function public.avatar_decor(uuid[]) from public;
grant execute on function public.avatar_decor(uuid[]) to anon, authenticated, service_role;

-- (c) The old per-profile hanky opt-in is gone (read by (a) above).
alter table public.intimate_profiles drop column if exists hanky_on_avatar;

-- (d) Postconditions.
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

  if exists (select 1 from public.profiles where privacy_settings ? 'flags_on_avatar') then
    raise exception 'privacy_settings.flags_on_avatar must be gone';
  end if;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public'
                and table_name = 'intimate_profiles'
                and column_name = 'hanky_on_avatar') then
    raise exception 'intimate_profiles.hanky_on_avatar must be gone';
  end if;
end
$verify$;
