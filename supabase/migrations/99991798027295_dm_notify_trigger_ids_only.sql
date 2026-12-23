-- DM push queue, step 2 of 3: the trigger stores ids only.
--
-- notify_on_direct_message() now:
--   * queues (recipient_id, conversation_id, message_id) and no text; the push
--     text is built at send time by claim_dm_push_batch() (99991798027290);
--   * queues nothing for a recipient whose DM push is off;
--   * writes generic text to notifications for every DM. The title used to be
--     the sender's name and the content a preview of the message, for every
--     recipient including discreet ones. The in-app inbox does not show
--     type='dm' notifications (get_inbox_feed reads messages directly), so
--     nothing visible changes.
--
-- Rollback: run the notify_on_direct_message() body in
-- docs/architecture/dm-push-rollback.sql. Rows queued in the new format stay valid, since the claim
-- function handles both formats.

create or replace function public.notify_on_direct_message()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Keep the rail fresh (nothing else maintains these columns).
  update public.conversations
     set last_message_id = new.id,
         last_message_at = new.created_at,
         updated_at = now()
   where id = new.conversation_id;

  -- System messages never notify.
  if coalesce(new.message_type, 'text') = 'system' then
    return new;
  end if;

  -- In-app notifications (deduped per conversation). Generic text only.
  insert into public.notifications (user_id, type, title, content, action_url, related_id, read)
  select cp.user_id, 'dm', 'New message', 'New message',
         '/messages?conversation=' || new.conversation_id::text,
         new.conversation_id, false
  from public.conversation_participants cp
  where cp.conversation_id = new.conversation_id
    and cp.user_id <> new.sender_id
    and coalesce(cp.is_muted, false) = false
  on conflict (user_id, related_id) where type = 'dm'
  do update set content = excluded.content, title = excluded.title,
                action_url = excluded.action_url, read = false,
                created_at = now(), updated_at = now();

  -- Web push: ids only, and only for recipients with DM push on.
  insert into public.dm_push_queue (recipient_id, conversation_id, message_id)
  select cp.user_id, new.conversation_id, new.id
  from public.conversation_participants cp
  join public.profiles rp on rp.user_id = cp.user_id
  where cp.conversation_id = new.conversation_id
    and cp.user_id <> new.sender_id
    and coalesce(cp.is_muted, false) = false
    and rp.dm_push_enabled = true;

  return new;
end $function$;

revoke all on function public.notify_on_direct_message() from public, anon, authenticated;
