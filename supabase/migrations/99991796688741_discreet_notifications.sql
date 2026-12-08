-- Discreet notifications (opt-in): profiles.privacy_settings.discreet_notifications.
--
-- A lock-screen push currently shows the sender's display name and the first 140
-- characters of the message (notify_on_direct_message -> dm_push_queue ->
-- push-dispatcher). For a member who turns discreet notifications on, the queue
-- row is written WITHOUT the name and the preview, so the text never leaves the
-- database and a stored queue row cannot leak it either. push-dispatcher sends
-- the neutral "New notification" text for every type.
--
-- The group-mention and trip-invitation email candidates gain the recipient's
-- user_id so the sender can pick the neutral email (subject, sender, body) for a
-- discreet member. dm_digest_candidates already returns user_id.
--
-- Plan: docs/plans/2026-12-08-member-privacy-security-design.md (slice 1).

do $patch$
declare
  v_src text := pg_get_functiondef('public.notify_on_direct_message()'::regprocedure);
  v_old text := $s$  INSERT INTO public.dm_push_queue (recipient_id, conversation_id, sender_name, preview)
  SELECT cp.user_id, NEW.conversation_id, COALESCE(v_sender, 'New message'), v_preview
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id$s$;
  v_new text := $s$  INSERT INTO public.dm_push_queue (recipient_id, conversation_id, sender_name, preview)
  SELECT cp.user_id, NEW.conversation_id,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE COALESCE(v_sender, 'New message') END,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE v_preview END
  FROM public.conversation_participants cp
  LEFT JOIN public.profiles rp ON rp.user_id = cp.user_id
  WHERE cp.conversation_id = NEW.conversation_id$s$;
begin
  if (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'notify_on_direct_message() no longer has the expected push-queue insert';
  end if;
  execute replace(v_src, v_old, v_new);
end
$patch$;

drop function if exists public.email_group_mention_candidates(integer, uuid);
create function public.email_group_mention_candidates(p_limit integer default 5, p_source uuid default null)
returns table(source_id uuid, recipient text, user_id uuid)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
 select e.id,lower(btrim(u.email)),e.user_id from public.email_group_mentions e join auth.users u on u.id=e.user_id
 join public.email_delivery_preferences p on p.user_id=e.user_id and p.group_mentions_enabled
 where e.created_at>now()-interval '24 hours' and (p_source is null or e.id=p_source) and u.email is not null and public.email_group_mention_current(e.id)
 and not exists(select 1 from public.email_outbox o where o.idempotency_key=encode(sha256(convert_to('group-mention:'||e.id::text,'UTF8')),'hex'))
 order by e.created_at,e.id limit greatest(1,least(coalesce(p_limit,5),25));
$function$;
revoke all on function public.email_group_mention_candidates(integer, uuid) from public, anon, authenticated;
grant execute on function public.email_group_mention_candidates(integer, uuid) to service_role;

drop function if exists public.email_trip_invitation_candidates(integer, uuid);
create function public.email_trip_invitation_candidates(p_limit integer default 5, p_source uuid default null)
returns table(source_id uuid, recipient text, user_id uuid)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
 select i.id,lower(btrim(u.email)),i.user_id from public.trip_member_invitations i join auth.users u on u.id=i.user_id
 join public.email_delivery_preferences p on p.user_id=i.user_id and p.trip_invites_enabled
 where i.status='pending' and i.email_requested and not i.email_cancelled and i.created_at>now()-interval '24 hours'
 and (p_source is null or i.id=p_source) and u.email is not null and public.trip_invitation_current(i.id)
 and not exists(select 1 from public.email_outbox o where o.idempotency_key=encode(sha256(convert_to('trip-invitation:'||i.id::text,'UTF8')),'hex'))
 order by i.created_at,i.id limit greatest(1,least(coalesce(p_limit,5),25));
$function$;
revoke all on function public.email_trip_invitation_candidates(integer, uuid) from public, anon, authenticated;
grant execute on function public.email_trip_invitation_candidates(integer, uuid) to service_role;

do $verify$
declare
  v_conv uuid;
  v_sender uuid;
  v_recipient uuid;
begin
  if position('discreet_notifications' in pg_get_functiondef('public.notify_on_direct_message()'::regprocedure)) = 0 then
    raise exception 'P1 failed: notify_on_direct_message() does not read the setting';
  end if;
  if has_function_privilege('authenticated', 'public.email_group_mention_candidates(integer,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.email_trip_invitation_candidates(integer,uuid)', 'EXECUTE') then
    raise exception 'P2 failed: email candidate functions are callable by clients';
  end if;

  -- Behaviour probe on a real two-person thread, rolled back.
  select cp.conversation_id into v_conv
    from public.conversation_participants cp
    join public.conversations c on c.id = cp.conversation_id and c.conversation_type = 'direct'
   group by cp.conversation_id having count(*) = 2 limit 1;
  if v_conv is null then return; end if;
  select user_id into v_sender from public.conversation_participants where conversation_id = v_conv order by user_id limit 1;
  select user_id into v_recipient from public.conversation_participants where conversation_id = v_conv and user_id <> v_sender limit 1;

  begin
    update public.conversation_participants set is_muted = false where conversation_id = v_conv;

    update public.profiles set privacy_settings = coalesce(privacy_settings, '{}'::jsonb) || '{"discreet_notifications": true}'
     where user_id = v_recipient;
    insert into public.messages (conversation_id, sender_id, content) values (v_conv, v_sender, 'probe text');
    if exists (select 1 from public.dm_push_queue
                where recipient_id = v_recipient and preview = 'probe text') then
      raise exception 'P3 failed: a discreet recipient''s queue row carries the message text';
    end if;
    if not exists (select 1 from public.dm_push_queue
                    where recipient_id = v_recipient and conversation_id = v_conv
                      and queued_at = now() and sender_name is null and preview is null) then
      raise exception 'P3b failed: no neutral queue row was written for the discreet recipient';
    end if;

    update public.profiles set privacy_settings = coalesce(privacy_settings, '{}'::jsonb) || '{"discreet_notifications": false}'
     where user_id = v_recipient;
    insert into public.messages (conversation_id, sender_id, content) values (v_conv, v_sender, 'probe text 2');
    if not exists (select 1 from public.dm_push_queue
                    where recipient_id = v_recipient and preview = 'probe text 2' and sender_name is not null) then
      raise exception 'P4 failed: a normal recipient lost the sender name or preview';
    end if;

    raise exception using errcode = 'QGOK0', message = 'probe done';
  exception when sqlstate 'QGOK0' then null;
  end;
end
$verify$;
