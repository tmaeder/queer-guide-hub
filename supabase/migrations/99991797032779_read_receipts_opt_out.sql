-- Read receipts become something a member can switch off.
--
-- Until now the double tick in a 1:1 chat was derived from the other
-- participant's conversation_participants.last_read_at, which is written every
-- time a conversation is opened. There was no way to stop sharing it, and the
-- column cannot simply stop being written: last_read_at also drives the
-- member's own unread counts (get_inbox_feed, get_inbox_counts,
-- api_private.get_inbox_unread_counts, email_dm_unread_count, ...).
--
-- So the shared value moves to its own column. receipt_read_at follows
-- last_read_at only while the participant's
-- profiles.privacy_settings.read_receipts is not false (absent = on). When the
-- setting is off it stays where it was: messages already read stay read for the
-- sender, nothing new is reported.
--
-- It is monotonic: marking a conversation unread lowers last_read_at for the
-- member's own counts but never takes back a receipt the sender already saw.
--
-- The client reads receipt_read_at from this release on. Phase 2 (a separate
-- migration, once every open tab runs a bundle that no longer selects
-- participants(*)) revokes SELECT (last_read_at) from authenticated, so the raw
-- value stops being readable through the API at all. Doing it here would break
-- the conversation list for every tab still on the old bundle.

alter table public.conversation_participants
  add column if not exists receipt_read_at timestamptz;

comment on column public.conversation_participants.receipt_read_at is
  'What other participants may see of this member''s read position. Follows last_read_at only while profiles.privacy_settings.read_receipts is not false; set by trg_conversation_participants_receipt, never by clients.';

create or replace function public.read_receipts_enabled(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select p.privacy_settings -> 'read_receipts' is distinct from 'false'::jsonb
       from public.profiles p
      where p.user_id = p_user
      limit 1),
    true);
$$;

revoke all on function public.read_receipts_enabled(uuid) from public, anon, authenticated;

create or replace function public.tg_conversation_participants_receipt()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.receipt_read_at := case
      when public.read_receipts_enabled(new.user_id) then new.last_read_at
      else null
    end;
    return new;
  end if;

  -- A client-supplied value is never trusted.
  if public.read_receipts_enabled(new.user_id) then
    new.receipt_read_at := greatest(old.receipt_read_at, new.last_read_at);
  else
    new.receipt_read_at := old.receipt_read_at;
  end if;
  return new;
end;
$$;

revoke all on function public.tg_conversation_participants_receipt() from public, anon, authenticated;

drop trigger if exists trg_conversation_participants_receipt on public.conversation_participants;
create trigger trg_conversation_participants_receipt
  before insert or update on public.conversation_participants
  for each row execute function public.tg_conversation_participants_receipt();

-- Backfill: nobody has opted out yet, so this reproduces exactly what was
-- already visible through last_read_at. Writes only rows that differ.
update public.conversation_participants
   set receipt_read_at = last_read_at
 where receipt_read_at is distinct from last_read_at
   and last_read_at is not null;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.conversation_participants
   where last_read_at is not null
     and receipt_read_at is null;
  if v_bad <> 0 then
    raise exception 'read_receipts_opt_out: % rows with last_read_at but no receipt_read_at', v_bad;
  end if;

  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.conversation_participants'::regclass
       and tgname = 'trg_conversation_participants_receipt'
       and not tgisinternal
  ) then
    raise exception 'read_receipts_opt_out: trigger missing';
  end if;

  if has_function_privilege('authenticated', 'public.read_receipts_enabled(uuid)', 'EXECUTE') then
    raise exception 'read_receipts_opt_out: read_receipts_enabled is callable by authenticated';
  end if;
end
$verify$;
