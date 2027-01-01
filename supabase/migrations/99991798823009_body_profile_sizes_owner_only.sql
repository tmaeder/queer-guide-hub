-- Clothing sizes are for the owner's shop filter and must not reach other members.
--
-- user_body_profile_members_read let any signed-in member read the whole row once
-- the owner chose "Show on my profile", sizes included. RLS filters rows, not
-- columns, and the owner needs the size columns under the same role, so the policy
-- is dropped and other members read through a function that returns everything but
-- the sizes. Visibility rules are unchanged: signed-in members only, and only when
-- visibility = 'members'. A client from before this change finds no row for another
-- member and hides the card.

create or replace function public.get_member_body_profile(p_user_id uuid)
returns table (
  user_id uuid,
  body_pictogram_key text,
  body_type text,
  height_cm smallint,
  weight_kg numeric,
  visibility text
)
language sql
stable
security definer
set search_path to ''
as $function$
  select b.user_id, b.body_pictogram_key, b.body_type, b.height_cm, b.weight_kg, b.visibility
  from public.user_body_profile b
  where b.user_id = p_user_id
    and b.visibility = 'members'
    and (select auth.uid()) is not null;
$function$;

revoke all on function public.get_member_body_profile(uuid) from public, anon;
grant execute on function public.get_member_body_profile(uuid) to authenticated, service_role;

drop policy if exists user_body_profile_members_read on public.user_body_profile;

do $verify$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_body_profile'
      and policyname <> 'user_body_profile_owner'
  ) then
    raise exception 'user_body_profile must be readable by its owner only';
  end if;
  if has_function_privilege('anon', 'public.get_member_body_profile(uuid)', 'execute') then
    raise exception 'get_member_body_profile must not be callable by anon';
  end if;
end
$verify$;
