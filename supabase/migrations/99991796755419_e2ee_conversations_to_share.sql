-- E2EE: find conversations where this device must share a key it holds.
--
-- A message sent to someone who has no message device yet is wrapped only for
-- the sender's devices. When the recipient's device appears, only a device that
-- holds that epoch can wrap it for them, and clients did that only on opening
-- that exact conversation. So the recipient saw "Encrypted message" until the
-- sender happened to reopen the thread (2026-12-08: homebasezrh -> thewimanuel1121,
-- two messages at epoch 1, recipient device registered 58 s later, never wrapped).
--
-- Clients now call this from every page (useShareMessageKeys) and heal what it
-- returns. Limited to conversations where p_device holds the newest epoch, so the
-- heal only adds wraps (or rotates past a revoked device) and never publishes a
-- new epoch for a thread nobody opened.
--
-- SECURITY INVOKER: RLS already limits wraps/epochs to the caller's
-- conversations, and p_device must be the caller's own active device.

create index if not exists e2ee_key_wraps_recipient_idx
  on public.e2ee_key_wraps (recipient_device_id);

create or replace function public.e2ee_conversations_to_share(p_device uuid)
returns table (conversation_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (
    select w.conversation_id, w.epoch
    from public.e2ee_key_wraps w
    join public.e2ee_devices me on me.id = w.recipient_device_id
    where w.recipient_device_id = p_device
      and me.user_id = (select auth.uid())
      and me.revoked_at is null
  ),
  holds_newest as (
    select m.conversation_id
    from mine m
    group by m.conversation_id
    having max(m.epoch) = (
      select max(e.epoch) from public.e2ee_conversation_epochs e
      where e.conversation_id = m.conversation_id
    )
  )
  select distinct m.conversation_id
  from mine m
  join holds_newest h on h.conversation_id = m.conversation_id
  join public.conversation_participants cp on cp.conversation_id = m.conversation_id
  join public.e2ee_devices d on d.user_id = cp.user_id and d.revoked_at is null
  where not exists (
    select 1 from public.e2ee_key_wraps x
    where x.conversation_id = m.conversation_id
      and x.epoch = m.epoch
      and x.recipient_device_id = d.id
  )
  limit 50;
$$;

revoke all on function public.e2ee_conversations_to_share(uuid) from public, anon;
grant execute on function public.e2ee_conversations_to_share(uuid) to authenticated;
