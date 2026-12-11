-- Ages for member cards (the /meet directory grid), per viewer.
--
-- The directory reads profiles directly under RLS, and date_of_birth is not a
-- column `authenticated` may select (it is never-public PII). This returns
-- only the derived age, for exactly the members get_public_profile_safe would
-- give it to (99991797019168):
--   * the member opted in: privacy_settings.age_visibility = 'public', and
--   * the viewer may see the full profile: profile_visibility public, or
--     community for a signed-in viewer, or friends for a friend.
-- The owner always gets their own age. A block in either direction, a hidden
-- test account, an unknown id, or no date of birth returns no row. A private
-- member's basic card (member_cards) therefore never carries an age.
-- At most 200 ids are read.

create or replace function public.member_ages(p_user_ids uuid[])
returns table (user_id uuid, age int)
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
           pr.date_of_birth,
           coalesce(pr.privacy_settings, '{}'::jsonb) as ps
      from public.profiles pr
     where pr.user_id = any ((p_user_ids)[1:200])
       and pr.date_of_birth is not null
  ),
  gated as (
    select t.user_id,
           t.date_of_birth,
           t.ps,
           v.id as viewer,
           (v.id is not null and v.id = t.user_id) as is_owner,
           case coalesce(t.ps ->> 'profile_visibility', 'public')
             when 'false' then 'private'
             when 'true' then 'public'
             else coalesce(t.ps ->> 'profile_visibility', 'public')
           end as profile_vis
      from target t
      cross join viewer v
     where not api_private.test_account_hidden(t.user_id)
       and not exists (
         select 1
           from public.user_relationships ur
          where v.id is not null
            and ur.relationship_type = 'block'
            and ur.status = 'accepted'
            and ((ur.user_id = t.user_id and ur.target_user_id = v.id)
              or (ur.user_id = v.id and ur.target_user_id = t.user_id))
       )
  )
  select g.user_id,
         date_part('year', age(current_date, g.date_of_birth))::int
    from gated g
   where g.is_owner
      or (g.ps ->> 'age_visibility' = 'public'
          and (g.profile_vis = 'public'
               or (g.profile_vis = 'community' and g.viewer is not null)
               or (g.profile_vis = 'friends' and g.viewer is not null
                   and public.are_friends(g.viewer, g.user_id))));
$function$;

comment on function public.member_ages(uuid[]) is
  'Derived age (never the date of birth) for member cards, per viewer. Opt-in via '
  'privacy_settings.age_visibility = ''public''; same audience rule as get_public_profile_safe.';

revoke all on function public.member_ages(uuid[]) from public, anon;
grant execute on function public.member_ages(uuid[]) to authenticated, service_role;

do $verify$
begin
  if not (select p.prosecdef from pg_proc p
           where p.oid = 'public.member_ages(uuid[])'::regprocedure) then
    raise exception 'member_ages must be SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public.member_ages(uuid[])', 'EXECUTE') then
    raise exception 'anon must not execute member_ages';
  end if;
  if exists (select 1 from public.member_ages(
               array['00000000-0000-0000-0000-000000000000'::uuid])) then
    raise exception 'member_ages must return no row for an unknown user';
  end if;
end
$verify$;
