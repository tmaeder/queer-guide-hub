-- Members directory: "members into X". The old Interests filter matched
-- English labels ("Technology") against profiles.interests slugs client-side,
-- so it never matched anyone, and since 99991798139914 that column is no
-- longer readable by members at all (it mirrors private picks).
--
-- Matches SHARED picks only (never the private `scene` group), any of the
-- given tags, and only members whose interests the viewer may see
-- (get_public_profile_safe's interests gate, the same one get_member_interests
-- and shared_interests_with use). Blocked pairs are excluded. Same shape as
-- member_ids_by_age: an id list the directory query narrows with `in`.
create or replace function public.member_ids_by_interests(p_tag_ids uuid[])
 returns setof uuid
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  with cand as (
    select ui.user_id, max(ui.created_at) as picked_at
      from public.user_interests ui
      join public.interest_terms it
        on it.tag_id = ui.tag_id and it.is_active and not it.is_private
     where (select auth.uid()) is not null
       and ui.tag_id = any (p_tag_ids[1:12])
       and ui.user_id <> (select auth.uid())
     group by ui.user_id
     order by max(ui.created_at) desc
     limit 300
  )
  select c.user_id
    from cand c
   where not public.intimate_is_blocked((select auth.uid()), c.user_id)
     and coalesce(api_private.get_public_profile_safe(c.user_id) ? 'interests', false)
$function$;

revoke all on function public.member_ids_by_interests(uuid[]) from public, anon;
grant execute on function public.member_ids_by_interests(uuid[]) to authenticated, service_role;

do $$
begin
  if has_function_privilege('anon', 'public.member_ids_by_interests(uuid[])', 'EXECUTE') then
    raise exception 'anon can call member_ids_by_interests';
  end if;
end $$;
