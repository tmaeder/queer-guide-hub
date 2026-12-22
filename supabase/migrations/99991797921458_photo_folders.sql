-- Picture folders on profiles.
--
-- A folder is seen by: its owner; all signed-in members ('members'); the
-- owner's accepted friends ('friends'); or only the owner ('private'). On top
-- of that the owner can unlock a folder for chosen members (shares), and take
-- it back by deleting the share.
--
-- A photo in a folder takes the folder's audience; a photo outside any folder
-- keeps its old is_public rule. Storage objects need no new policy: the
-- user-photos SELECT policy reads user_photos under the caller's RLS, so the
-- rule below gates the files too.
--
-- content_labels / has_face hold the on-device photo check (src/lib/photoCheck.ts),
-- the same labels profile pictures carry in their URL fragment.

create table public.user_photo_albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  visibility text not null default 'private'
    check (visibility in ('members', 'friends', 'private')),
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index user_photo_albums_user_idx on public.user_photo_albums (user_id);

create table public.user_photo_album_shares (
  album_id uuid not null references public.user_photo_albums(id) on delete cascade,
  grantee_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (album_id, grantee_id)
);
create index user_photo_album_shares_grantee_idx on public.user_photo_album_shares (grantee_id);

alter table public.user_photos
  add column album_id uuid references public.user_photo_albums(id) on delete cascade,
  add column content_labels text[] not null default '{}'
    check (content_labels <@ array['porn', 'sexual', 'nudity', 'graphic-media']::text[]),
  add column has_face boolean;
create index user_photos_album_idx on public.user_photos (album_id) where album_id is not null;

-- SECURITY DEFINER so the check can read albums and shares regardless of the
-- caller's own RLS on them (and so the policies below cannot recurse).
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
          and (
            a.visibility = 'members'
            or (a.visibility = 'friends' and api_private.are_friends(viewer => auth.uid(), owner => a.user_id))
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

create or replace function api_private.owns_photo_album(p_album uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.user_photo_albums a
    where a.id = p_album and a.user_id = auth.uid()
  )
$$;
revoke all on function api_private.owns_photo_album(uuid) from public, anon;
grant execute on function api_private.owns_photo_album(uuid) to authenticated, service_role;

-- Albums
alter table public.user_photo_albums enable row level security;
create policy "Photo albums owner" on public.user_photo_albums
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Photo albums read" on public.user_photo_albums
  for select to authenticated
  using (api_private.can_view_photo_album(id) or api_private.has_role_jwt('admin'::app_role));
create policy "Photo albums service" on public.user_photo_albums
  for all to service_role using (true) with check (true);

-- Shares: the album owner manages them; a grantee sees (and may drop) their own.
alter table public.user_photo_album_shares enable row level security;
create policy "Photo album shares owner" on public.user_photo_album_shares
  for all to authenticated
  using (api_private.owns_photo_album(album_id))
  with check (api_private.owns_photo_album(album_id) and grantee_id <> (select auth.uid()));
create policy "Photo album shares grantee read" on public.user_photo_album_shares
  for select to authenticated
  using (grantee_id = (select auth.uid()));
create policy "Photo album shares grantee leave" on public.user_photo_album_shares
  for delete to authenticated
  using (grantee_id = (select auth.uid()));
create policy "Photo album shares service" on public.user_photo_album_shares
  for all to service_role using (true) with check (true);

grant select, insert, update, delete on public.user_photo_albums to authenticated;
grant select, insert, delete on public.user_photo_album_shares to authenticated;
grant all on public.user_photo_albums, public.user_photo_album_shares to service_role;

-- Photos: a photo in a folder follows the folder; a photo may only be put in
-- one of its owner's own folders.
drop policy "User photos read access" on public.user_photos;
create policy "User photos read access" on public.user_photos
  for select
  using (
    (select auth.uid()) = user_id
    or api_private.has_role_jwt('admin'::app_role)
    or (
      album_id is null
      and (
        (is_public = true and (select auth.uid()) <> user_id)
        or (
          is_public = false
          and (select auth.uid()) <> user_id
          and exists (
            select 1 from public.user_relationships ur
            where (
                (ur.user_id = (select auth.uid()) and ur.target_user_id = user_photos.user_id)
                or (ur.user_id = user_photos.user_id and ur.target_user_id = (select auth.uid()))
              )
              and ur.status = 'accepted'
          )
        )
      )
    )
    or (album_id is not null and api_private.can_view_photo_album(album_id))
  );

drop policy "User photos insert" on public.user_photos;
create policy "User photos insert" on public.user_photos
  for insert
  with check (
    ((select auth.uid()) = user_id or api_private.has_role_jwt('admin'::app_role))
    and (
      album_id is null
      or exists (
        select 1 from public.user_photo_albums a
        where a.id = album_id and a.user_id = user_photos.user_id
      )
    )
  );

drop policy "User photos update" on public.user_photos;
create policy "User photos update" on public.user_photos
  for update
  using ((select auth.uid()) = user_id or api_private.has_role_jwt('admin'::app_role))
  with check (
    ((select auth.uid()) = user_id or api_private.has_role_jwt('admin'::app_role))
    and (
      album_id is null
      or exists (
        select 1 from public.user_photo_albums a
        where a.id = album_id and a.user_id = user_photos.user_id
      )
    )
  );
