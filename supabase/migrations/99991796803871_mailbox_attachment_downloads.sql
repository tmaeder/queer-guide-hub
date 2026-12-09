-- Mail attachment downloads.
--
-- The inbound mail worker (workers/travel-inbox) now stores attachment bytes in
-- the private R2 bucket and registers each file in private_images_r2 under
-- bucket 'mailbox-attachments', name '<owner_id>/<email_id>/<n>'. This file:
--   1. lets that bucket hold non-image files from a fixed allowlist,
--   2. records each file's size (per-owner daily byte budget),
--   3. gives can_access_private_image a mailbox branch: only the owner of a
--      live email may read; nobody may upload or delete through the user path
--      (the worker writes with the service role),
--   4. adds two service-role RPCs for the worker: the 24h byte budget and the
--      orphan list its hourly sweeper deletes from R2.

-- 1. Content types. Images keep the old rule; mailbox files use the allowlist
--    the worker enforces (defence in depth: a row with any other type fails).
alter table public.private_images_r2 drop constraint if exists private_images_r2_content_type_check;
alter table public.private_images_r2 add constraint private_images_r2_content_type_check check (
  case when bucket_id = 'mailbox-attachments' then content_type in (
    'application/pdf',
    'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif',
    'text/calendar', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation')
  else content_type like 'image/%' end
);

-- 2. Size, for the per-owner budget. Nullable: existing image rows never had it.
alter table public.private_images_r2 add column if not exists size_bytes bigint
  check (size_bytes is null or size_bytes > 0);

-- 3. Access rule.
create or replace function public.can_access_private_image(p_bucket text, p_name text, p_action text)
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
    -- Owner only. Admins can read mailbox_emails through RLS, but not the files.
    when 'mailbox-attachments' then
      p_action = 'read'
      and split_part(p_name,'/',1) = auth.uid()::text
      and case
        when split_part(p_name,'/',2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then exists(
          select 1 from public.mailbox_emails e
          where e.id = split_part(p_name,'/',2)::uuid
            and e.owner_id = auth.uid()
            and e.deleted_at is null)
        else false end
    else false end;
$$;
revoke all on function public.can_access_private_image(text,text,text) from public, anon;
grant execute on function public.can_access_private_image(text,text,text) to authenticated, service_role;

-- 4a. Bytes stored for an owner's mail in the last 24 hours.
create or replace function public.mailbox_attachment_bytes_24h(p_owner uuid)
returns bigint language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(sum(size_bytes), 0)::bigint
  from public.private_images_r2
  where bucket_id = 'mailbox-attachments'
    and owner_id = p_owner
    and created_at > now() - interval '24 hours';
$$;
revoke all on function public.mailbox_attachment_bytes_24h(uuid) from public, anon, authenticated;
grant execute on function public.mailbox_attachment_bytes_24h(uuid) to service_role;

-- 4b. Files whose email is gone (purge cron, user hard delete) or soft-deleted.
--     The 1h grace covers a file written moments before its email row.
create or replace function public.mailbox_attachment_orphans(p_limit int default 200)
returns table(id uuid, name text) language sql stable security definer set search_path = public, pg_temp
as $$
  select r.id, r.name
  from public.private_images_r2 r
  where r.bucket_id = 'mailbox-attachments'
    and r.created_at < now() - interval '1 hour'
    and not exists (
      select 1 from public.mailbox_emails e
      where split_part(r.name,'/',2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and e.id = split_part(r.name,'/',2)::uuid
        and e.deleted_at is null)
  order by r.created_at
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;
revoke all on function public.mailbox_attachment_orphans(int) from public, anon, authenticated;
grant execute on function public.mailbox_attachment_orphans(int) to service_role;

do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('public.can_access_private_image(text,text,text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('when ''mailbox-attachments'' then' in v_src) = 0 then
    raise exception 'mailbox branch missing from can_access_private_image';
  end if;
  if has_function_privilege('authenticated', 'public.mailbox_attachment_orphans(int)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mailbox_attachment_bytes_24h(uuid)', 'EXECUTE') then
    raise exception 'mailbox attachment RPCs must be service_role only';
  end if;
end
$verify$;
