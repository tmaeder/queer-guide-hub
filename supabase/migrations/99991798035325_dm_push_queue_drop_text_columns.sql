-- DM push queue: drop the text columns.
--
-- Since 99991798027295 the trigger writes only recipient, conversation and
-- message ids, and on 2026-12-23 the queue held 0 rows without a message_id.
-- The last reader of sender_name / preview was the old-format branch of
-- claim_dm_push_batch(). This removes that branch, deletes any old-format row
-- left (it would carry message text; its push is dropped), makes message_id
-- NOT NULL and drops the two columns. The claim's return shape is unchanged.
--
-- Rollback: add the two columns back (nullable), make message_id nullable,
-- and re-create claim_dm_push_batch() from 99991798027290.

delete from public.dm_push_queue where message_id is null;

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
           coalesce(sp.display_name, 'New message') as sender_name,
           case coalesce(m.message_type, 'text')
             when 'image' then '📷 Photo'
             when 'gif' then 'GIF'
             when 'sticker' then 'Sticker'
             when 'voice' then '🎤 Voice message'
             else case when m.ciphertext is not null then '🔒 New message'
                       else left(coalesce(m.content, ''), 140) end
           end as preview
    from pending p
    join public.profiles pr on pr.user_id = p.recipient_id
    join public.conversation_participants cp
      on cp.conversation_id = p.conversation_id and cp.user_id = p.recipient_id
    join public.messages m on m.id = p.message_id
    left join public.profiles sp on sp.user_id = m.sender_id
    where pr.dm_push_enabled = true
      and (pr.dnd_until is null or pr.dnd_until < now())
      and coalesce(cp.is_muted, false) = false
      and m.deleted_at is null
      and (m.expires_at is null or m.expires_at > now())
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

alter table public.dm_push_queue
  alter column message_id set not null,
  drop column if exists sender_name,
  drop column if exists preview;
