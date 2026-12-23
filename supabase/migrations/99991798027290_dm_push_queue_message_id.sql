-- DM push queue, step 1 of 3: reference the message instead of copying it.
--
-- notify_on_direct_message() copied the sender's name and up to 140 characters
-- of the message into dm_push_queue, and claim_dm_push_batch() only marked rows
-- processed. The copies outlived message deletion and expiry.
--
-- This migration adds dm_push_queue.message_id (ON DELETE CASCADE, so deleting
-- or expiring a message deletes its queue rows) and teaches the claim function
-- to build the push text from the message at send time. Rows without a
-- message_id (queued before 99991798027295) keep the old behaviour until they
-- are processed. The return shape is unchanged, so push-dispatcher needs no
-- change.
--
-- At send time a new-format row is dropped unless all of these still hold:
-- the recipient has DM push on, is not in do-not-disturb, is still a
-- participant, has not muted the conversation, and the message exists, is not
-- deleted and has not expired. A discreet recipient gets NULL name and
-- preview (push-dispatcher then sends its neutral text).
--
-- Delivery stays at-most-once: the claim marks every pending row processed in
-- the same statement (FOR UPDATE SKIP LOCKED), including rows it drops.
--
-- Rollback: run the claim_dm_push_batch() body in
-- docs/architecture/dm-push-rollback.sql, then drop the column.

alter table public.dm_push_queue
  add column if not exists message_id uuid references public.messages(id) on delete cascade;

create index if not exists dm_push_queue_message_id_idx on public.dm_push_queue (message_id);

create or replace function public.claim_dm_push_batch()
returns table(recipient_id uuid, conversation_id uuid, sender_name text, preview text)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  return query
  with pending as (
    select q.* from public.dm_push_queue q
    where q.processed_at is null
    for update skip locked
  ),
  marked as (
    update public.dm_push_queue d set processed_at = now()
    where d.id in (select p.id from pending p)
  ),
  eligible as (
    select p.recipient_id, p.conversation_id, p.queued_at,
           coalesce(pr.privacy_settings->>'discreet_notifications', '') = 'true' as discreet,
           case when p.message_id is null then p.sender_name
                else coalesce(sp.display_name, 'New message') end as sender_name,
           case when p.message_id is null then p.preview
                else case coalesce(m.message_type, 'text')
                       when 'image' then '📷 Photo'
                       when 'gif' then 'GIF'
                       when 'sticker' then 'Sticker'
                       when 'voice' then '🎤 Voice message'
                       else case when m.ciphertext is not null then '🔒 New message'
                                 else left(coalesce(m.content, ''), 140) end
                     end end as preview
    from pending p
    join public.profiles pr on pr.user_id = p.recipient_id
    join public.conversation_participants cp
      on cp.conversation_id = p.conversation_id and cp.user_id = p.recipient_id
    left join public.messages m on m.id = p.message_id
    left join public.profiles sp on sp.user_id = m.sender_id
    where pr.dm_push_enabled = true
      and (pr.dnd_until is null or pr.dnd_until < now())
      and coalesce(cp.is_muted, false) = false
      and (p.message_id is null
           or (m.id is not null
               and m.deleted_at is null
               and (m.expires_at is null or m.expires_at > now())))
  )
  select distinct on (e.recipient_id, e.conversation_id)
    e.recipient_id, e.conversation_id,
    case when e.discreet then null else e.sender_name end,
    case when e.discreet then null else e.preview end
  from eligible e
  order by e.recipient_id, e.conversation_id, e.queued_at desc;
end $function$;

revoke all on function public.claim_dm_push_batch() from public, anon, authenticated;
grant execute on function public.claim_dm_push_batch() to service_role;
