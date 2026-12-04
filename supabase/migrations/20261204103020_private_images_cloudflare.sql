-- Supabase keeps authorization metadata; private image bytes live only in R2.
create table public.private_images_r2 (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null check (bucket_id in ('user-photos','trip-photos','trip-documents','dam-private','personality-attachments','mailbox-attachments')),
  name text not null check (length(name) between 1 and 1024 and name !~ '(^/|\.\.|[[:cntrl:]])'),
  owner_id uuid not null references auth.users(id) on delete restrict,
  content_type text not null check (content_type like 'image/%'),
  created_at timestamptz not null default now(),
  unique(bucket_id,name)
);
create index private_images_r2_owner_idx on public.private_images_r2(owner_id);

create function public.can_access_private_image(p_bucket text, p_name text, p_action text)
returns boolean language sql stable security invoker set search_path = public, pg_temp
as $$
  select auth.uid() is not null and p_action in ('read','upload','delete') and case p_bucket
    when 'user-photos' then
      split_part(p_name,'/',1) = auth.uid()::text
      or (p_action = 'read' and (
        exists(select 1 from public.user_photos p where p.storage_path = p_name)
        or (split_part(p_name,'/',2) = 'chat-media' and case
          when split_part(p_name,'/',3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then public.is_conversation_participant(split_part(p_name,'/',3)::uuid, auth.uid()) else false end)
      ))
    when 'trip-photos' then case
      when split_part(p_name,'/',1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        case p_action
          when 'read' then public.is_trip_member(split_part(p_name,'/',1)::uuid, auth.uid())
          when 'upload' then public.is_trip_member(split_part(p_name,'/',1)::uuid, auth.uid()) and split_part(p_name,'/',2) = auth.uid()::text
          else split_part(p_name,'/',2) = auth.uid()::text end
      else false end
    when 'trip-documents' then split_part(p_name,'/',1) = auth.uid()::text
    when 'dam-private' then
      public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[])
      or (p_action = 'read' and split_part(p_name,'/',1) = 'partner' and public.has_any_role_jwt(array['partner']::public.app_role[]))
    when 'personality-attachments' then public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[])
    else false end;
$$;
revoke all on function public.can_access_private_image(text,text,text) from public, anon;
grant execute on function public.can_access_private_image(text,text,text) to authenticated, service_role;

alter table public.private_images_r2 enable row level security;
revoke all on public.private_images_r2 from public, anon, authenticated;
grant select on public.private_images_r2 to authenticated;
grant all on public.private_images_r2 to service_role;
create policy private_image_read on public.private_images_r2 for select to authenticated
using (public.can_access_private_image(bucket_id,name,'read'));
