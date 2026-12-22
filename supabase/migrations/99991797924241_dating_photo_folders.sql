-- Picture folders on dating profiles (on top of 99991797921454_photo_folders).
--
-- A folder now has a context: 'profile' (the ordinary gallery) or 'dating'
-- (the 18+ dating tab). A dating folder is seen by all dating members
-- ('members'), mutual matches only ('matches'), or only the owner ('private'),
-- plus anyone the owner shares it with.
--
-- Every non-owner view of a dating folder additionally requires that BOTH
-- sides are dating-eligible (opted in, 18+ consent, approved) and that the pair
-- passes dating_pair_eligible (blocks and the owner's solo rules). A share does
-- not bypass this: it unlocks a folder for one person inside the dating layer,
-- never outside it.

alter table public.user_photo_albums
  add column context text not null default 'profile' check (context in ('profile', 'dating'));

alter table public.user_photo_albums drop constraint user_photo_albums_visibility_check;
alter table public.user_photo_albums add constraint user_photo_albums_visibility_check check (
  (context = 'profile' and visibility in ('members', 'friends', 'private'))
  or (context = 'dating' and visibility in ('members', 'matches', 'private'))
);

create or replace function api_private.can_view_photo_album(p_album uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
    from public.user_photo_albums a
    where a.id = p_album
      and (
        a.user_id = auth.uid()
        or (
          auth.uid() is not null
          and a.context = 'profile'
          and (
            a.visibility = 'members'
            or (a.visibility = 'friends' and api_private.are_friends(viewer => auth.uid(), owner => a.user_id))
            or exists (
              select 1 from public.user_photo_album_shares s
              where s.album_id = a.id and s.grantee_id = auth.uid()
            )
          )
        )
        or (
          auth.uid() is not null
          and a.context = 'dating'
          and api_private.is_intimate_eligible(p_uid => auth.uid())
          and api_private.is_intimate_eligible(p_uid => a.user_id)
          and public.dating_pair_eligible(a.user_id)
          and (
            a.visibility = 'members'
            or (
              a.visibility = 'matches'
              and exists (
                select 1
                from public.intimate_likes l1
                join public.intimate_likes l2
                  on l2.actor_id = l1.target_id and l2.target_id = l1.actor_id
                where l1.actor_id = dating_private.profile_id_for_uid(auth.uid())
                  and l1.target_id = dating_private.profile_id_for_uid(a.user_id)
              )
            )
            or exists (
              select 1 from public.user_photo_album_shares s
              where s.album_id = a.id and s.grantee_id = auth.uid()
            )
          )
        )
      )
  )
$$;
revoke all on function api_private.can_view_photo_album(uuid) from public, anon;
grant execute on function api_private.can_view_photo_album(uuid) to authenticated, service_role;
