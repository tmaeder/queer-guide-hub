-- End-to-end encrypted messaging (v1: conversation keys).
--
-- The server stores only public device keys, per-device wrapped conversation
-- keys and ciphertext. Private keys are generated in the browser with WebCrypto
-- (non-extractable, IndexedDB) and never leave the device. Design and threat
-- model: docs/architecture/messaging-e2ee.md.
--
--   e2ee_devices              one row per browser/device: public P-256 key
--   e2ee_conversation_epochs  key periods; a new epoch is published when a
--                             member or device leaves (rotation)
--   e2ee_key_wraps            the epoch's AES-256 key, wrapped per recipient
--                             device with authenticated ECDH (sender static +
--                             ephemeral), bound to conversation + epoch
--   messages.ciphertext       AES-256-GCM over {content, metadata, attachments}
--
-- Once a conversation has an epoch, the database REFUSES plaintext user
-- messages (trigger below), so an old cached bundle or a buggy client cannot
-- silently downgrade a thread. System threads (system_kind, e.g. the travel
-- inbox) are server-authored and stay plaintext by design.
--
-- Before this migration notify_on_direct_message copied up to 140 characters of
-- every DM into notifications + dm_push_queue (and so to push providers); for
-- encrypted rows the preview is now a fixed label.

-- ── devices ────────────────────────────────────────────────────────────────
create table if not exists public.e2ee_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- base64 of the 65-byte uncompressed P-256 point
  public_key text not null unique check (public_key ~ '^[A-Za-z0-9+/]{87}=$'),
  label text check (label is null or length(label) <= 80),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists e2ee_devices_user_active_idx
  on public.e2ee_devices (user_id) where revoked_at is null;

alter table public.e2ee_devices enable row level security;
-- Public keys are public: anyone who may message a user must be able to encrypt
-- to them. Writes only through the RPCs below.
drop policy if exists e2ee_devices_read on public.e2ee_devices;
create policy e2ee_devices_read on public.e2ee_devices
  for select to authenticated using (true);

-- ── epochs + wraps ─────────────────────────────────────────────────────────
create table if not exists public.e2ee_conversation_epochs (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  epoch int not null check (epoch >= 1),
  created_by uuid not null,
  creator_device_id uuid not null references public.e2ee_devices(id),
  created_at timestamptz not null default now(),
  primary key (conversation_id, epoch)
);

create table if not exists public.e2ee_key_wraps (
  conversation_id uuid not null,
  epoch int not null,
  recipient_device_id uuid not null references public.e2ee_devices(id) on delete cascade,
  wrapper_device_id uuid not null references public.e2ee_devices(id),
  -- base64(ephemeral pub 65 || iv 12 || AES-GCM(32-byte key) 48) = 125 bytes
  wrapped_key text not null check (length(wrapped_key) = 168),
  created_at timestamptz not null default now(),
  primary key (conversation_id, epoch, recipient_device_id),
  foreign key (conversation_id, epoch)
    references public.e2ee_conversation_epochs(conversation_id, epoch) on delete cascade
);

alter table public.e2ee_conversation_epochs enable row level security;
alter table public.e2ee_key_wraps enable row level security;

drop policy if exists e2ee_epochs_read on public.e2ee_conversation_epochs;
create policy e2ee_epochs_read on public.e2ee_conversation_epochs
  for select to authenticated
  using (public.is_conversation_participant(conversation_id, (select auth.uid())));

-- Participants may see every wrap of the conversation: each is encrypted to one
-- device, and clients need the full set to find devices still missing a key.
drop policy if exists e2ee_wraps_read on public.e2ee_key_wraps;
create policy e2ee_wraps_read on public.e2ee_key_wraps
  for select to authenticated
  using (public.is_conversation_participant(conversation_id, (select auth.uid())));

revoke all on public.e2ee_devices, public.e2ee_conversation_epochs, public.e2ee_key_wraps
  from anon, authenticated;
grant select on public.e2ee_devices, public.e2ee_conversation_epochs, public.e2ee_key_wraps
  to authenticated;
grant all on public.e2ee_devices, public.e2ee_conversation_epochs, public.e2ee_key_wraps
  to service_role;

-- ── messages columns ───────────────────────────────────────────────────────
alter table public.messages add column if not exists ciphertext text;
alter table public.messages add column if not exists key_epoch int;

alter table public.messages drop constraint if exists messages_ciphertext_shape;
alter table public.messages add constraint messages_ciphertext_shape check (
  ciphertext is null
  or (content = '' and key_epoch is not null
      -- metadata/attachments travel inside the ciphertext; columns keep their defaults
      and coalesce(metadata, '{}'::jsonb) = '{}'::jsonb
      and coalesce(attachments, '[]'::jsonb) = '[]'::jsonb)
);

-- ── RPCs ───────────────────────────────────────────────────────────────────
create or replace function public.e2ee_register_device(p_public_key text, p_label text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if (select count(*) from public.e2ee_devices where user_id = v_uid and revoked_at is null) >= 20 then
    raise exception 'e2ee_too_many_devices' using errcode = 'P0001',
      hint = 'Revoke an old device first.';
  end if;
  insert into public.e2ee_devices (user_id, public_key, label)
  values (v_uid, p_public_key, nullif(left(p_label, 80), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.e2ee_revoke_device(p_device uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.e2ee_devices set revoked_at = now()
   where id = p_device and user_id = auth.uid() and revoked_at is null;
$$;

-- Validates a wrap batch: every recipient is an active device of a current
-- participant, and the wrapper is the caller's own active device.
create or replace function public.e2ee_assert_wraps(p_conversation uuid, p_device uuid, p_wraps jsonb)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not public.is_conversation_participant(p_conversation, auth.uid()) then
    raise exception 'not a participant' using errcode = '42501';
  end if;
  if exists (select 1 from public.conversations where id = p_conversation and system_kind is not null) then
    raise exception 'e2ee_not_supported_for_system_threads' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.e2ee_devices
                  where id = p_device and user_id = auth.uid() and revoked_at is null) then
    raise exception 'e2ee_unknown_device' using errcode = '42501';
  end if;
  if jsonb_typeof(p_wraps) <> 'array' or jsonb_array_length(p_wraps) = 0
     or jsonb_array_length(p_wraps) > 500 then
    raise exception 'e2ee_bad_wraps' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_wraps) w
    where not exists (
      select 1 from public.e2ee_devices d
      join public.conversation_participants cp
        on cp.user_id = d.user_id and cp.conversation_id = p_conversation
      where d.id = (w->>'recipient_device_id')::uuid and d.revoked_at is null)
  ) then
    raise exception 'e2ee_recipient_not_participant_device' using errcode = '22023';
  end if;
end;
$$;

-- Publish the NEXT epoch. Exactly one client wins a race; the loser gets
-- e2ee_epoch_conflict and reloads.
create or replace function public.e2ee_publish_epoch(
  p_conversation uuid, p_epoch int, p_device uuid, p_wraps jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.e2ee_assert_wraps(p_conversation, p_device, p_wraps);
  perform pg_advisory_xact_lock(hashtext('e2ee_epoch:' || p_conversation::text));
  if p_epoch <> coalesce((select max(epoch) from public.e2ee_conversation_epochs
                           where conversation_id = p_conversation), 0) + 1 then
    raise exception 'e2ee_epoch_conflict' using errcode = 'P0001';
  end if;
  insert into public.e2ee_conversation_epochs (conversation_id, epoch, created_by, creator_device_id)
  values (p_conversation, p_epoch, auth.uid(), p_device);
  insert into public.e2ee_key_wraps (conversation_id, epoch, recipient_device_id, wrapper_device_id, wrapped_key)
  select p_conversation, p_epoch, (w->>'recipient_device_id')::uuid, p_device, w->>'wrapped_key'
  from jsonb_array_elements(p_wraps) w
  on conflict do nothing;
end;
$$;

-- Add wraps of existing epochs for devices that joined later (new device of a
-- member, or a new member: they get history, as before encryption).
create or replace function public.e2ee_add_wraps(p_conversation uuid, p_device uuid, p_wraps jsonb)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_n int;
begin
  perform public.e2ee_assert_wraps(p_conversation, p_device, p_wraps);
  insert into public.e2ee_key_wraps (conversation_id, epoch, recipient_device_id, wrapper_device_id, wrapped_key)
  select p_conversation, (w->>'epoch')::int, (w->>'recipient_device_id')::uuid, p_device, w->>'wrapped_key'
  from jsonb_array_elements(p_wraps) w
  join public.e2ee_conversation_epochs e
    on e.conversation_id = p_conversation and e.epoch = (w->>'epoch')::int
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.e2ee_register_device(text, text) from public, anon;
revoke all on function public.e2ee_revoke_device(uuid) from public, anon;
revoke all on function public.e2ee_assert_wraps(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.e2ee_publish_epoch(uuid, int, uuid, jsonb) from public, anon;
revoke all on function public.e2ee_add_wraps(uuid, uuid, jsonb) from public, anon;
grant execute on function public.e2ee_register_device(text, text) to authenticated;
grant execute on function public.e2ee_revoke_device(uuid) to authenticated;
grant execute on function public.e2ee_publish_epoch(uuid, int, uuid, jsonb) to authenticated;
grant execute on function public.e2ee_add_wraps(uuid, uuid, jsonb) to authenticated;

-- ── no plaintext in encrypted threads ──────────────────────────────────────
create or replace function public.messages_e2ee_enforce()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.ciphertext is not null then
    if not exists (select 1 from public.e2ee_conversation_epochs
                    where conversation_id = NEW.conversation_id and epoch = NEW.key_epoch) then
      raise exception 'e2ee_unknown_epoch' using errcode = '22023';
    end if;
    return NEW;
  end if;
  -- Plaintext is still fine for: system messages, soft-deleted rows, and
  -- conversations that never published a key.
  if coalesce(NEW.message_type, 'text') = 'system' or NEW.deleted_at is not null then
    return NEW;
  end if;
  if exists (select 1 from public.e2ee_conversation_epochs where conversation_id = NEW.conversation_id) then
    raise exception 'e2ee_required' using errcode = 'P0001',
      hint = 'This conversation is end-to-end encrypted; reload the app.';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_messages_e2ee_enforce on public.messages;
create trigger trg_messages_e2ee_enforce
  before insert or update on public.messages
  for each row execute function public.messages_e2ee_enforce();

-- ── previews no longer carry message text for encrypted rows ───────────────
do $patch$
declare
  v_def text := pg_get_functiondef('public.notify_on_direct_message()'::regprocedure);
  v_from text := $f$ELSE left(COALESCE(NEW.content, ''), 140)$f$;
  v_to text := $t$ELSE CASE WHEN NEW.ciphertext IS NOT NULL THEN '🔒 New message'
                     ELSE left(COALESCE(NEW.content, ''), 140) END$t$;
begin
  if position(v_to in v_def) > 0 then
    return; -- already patched
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'notify_on_direct_message: preview anchor not found exactly once';
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

-- ── postconditions ─────────────────────────────────────────────────────────
do $verify$
begin
  -- comments stripped: a comment mentioning ciphertext must not satisfy this
  if position('ciphertext' in regexp_replace(
       pg_get_functiondef('public.notify_on_direct_message()'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1: notify_on_direct_message still previews ciphertext rows';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_messages_e2ee_enforce'
                  and tgrelid = 'public.messages'::regclass and tgenabled <> 'D') then
    raise exception 'P2: plaintext guard trigger not attached';
  end if;
  if has_function_privilege('anon', 'public.e2ee_publish_epoch(uuid,int,uuid,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.e2ee_register_device(text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.e2ee_assert_wraps(uuid,uuid,jsonb)', 'EXECUTE') then
    raise exception 'P3: e2ee RPC reachable by the wrong role';
  end if;
  if has_table_privilege('authenticated', 'public.e2ee_key_wraps', 'INSERT')
     or has_table_privilege('authenticated', 'public.e2ee_devices', 'INSERT') then
    raise exception 'P4: e2ee tables writable outside the RPCs';
  end if;
end
$verify$;
