-- Backup key + end-to-end encrypted document vault.
-- Design: docs/architecture/backup-key.md.
--
-- The backup key is a random 256-bit key made in the member's browser. The
-- server only ever stores it WRAPPED:
--   * by a passphrase (PBKDF2-SHA256, 600,000 rounds) - works in every browser;
--   * by a passkey's PRF output (WebAuthn PRF extension) - one wrap per passkey.
-- Either unwraps it on a new device. Queer Guide cannot: it never sees the
-- passphrase or the PRF output.
--
-- Personal documents (trip_id IS NULL: passport, ID) uploaded with a backup key
-- are encrypted in the browser with a per-file key; the file key is stored
-- wrapped by the backup key. Documents attached to a shared trip are NOT
-- end-to-end encrypted, because trip members must be able to open them; a
-- CHECK keeps an encrypted document from being moved onto a trip, where no
-- co-member could open it.

create table if not exists public.e2ee_backup_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version smallint not null default 1 check (version = 1),
  -- {"kdf":"pbkdf2-sha256","iter":600000,"salt":b64,"iv":b64,"ct":b64}
  passphrase_wrap jsonb not null check (
    passphrase_wrap ?& array['kdf','iter','salt','iv','ct']
    and (passphrase_wrap->>'iter')::int >= 600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.e2ee_backup_key_passkey_wraps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.e2ee_backup_keys(user_id) on delete cascade,
  credential_id text not null check (credential_id ~ '^[A-Za-z0-9_-]{16,1400}$'),
  prf_salt text not null check (length(prf_salt) between 40 and 64),
  -- {"iv":b64,"ct":b64}
  wrap jsonb not null check (wrap ?& array['iv','ct']),
  created_at timestamptz not null default now(),
  unique (user_id, credential_id)
);

alter table public.e2ee_backup_keys enable row level security;
alter table public.e2ee_backup_key_passkey_wraps enable row level security;
revoke all on public.e2ee_backup_keys, public.e2ee_backup_key_passkey_wraps from public, anon;
grant select, insert, update, delete on public.e2ee_backup_keys, public.e2ee_backup_key_passkey_wraps to authenticated;

-- Owner only, every command. The wraps are useless without the passphrase or
-- the passkey, but nobody else has a reason to hold even those.
drop policy if exists e2ee_backup_keys_owner on public.e2ee_backup_keys;
create policy e2ee_backup_keys_owner on public.e2ee_backup_keys
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists e2ee_backup_key_passkey_wraps_owner on public.e2ee_backup_key_passkey_wraps;
create policy e2ee_backup_key_passkey_wraps_owner on public.e2ee_backup_key_passkey_wraps
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Two-factor members: same restrictive test as the other private tables.
drop policy if exists mfa_required on public.e2ee_backup_keys;
create policy mfa_required on public.e2ee_backup_keys as restrictive for all to authenticated
  using ((select api_private.mfa_ok())) with check ((select api_private.mfa_ok()));
drop policy if exists mfa_required on public.e2ee_backup_key_passkey_wraps;
create policy mfa_required on public.e2ee_backup_key_passkey_wraps as restrictive for all to authenticated
  using ((select api_private.mfa_ok())) with check ((select api_private.mfa_ok()));

-- Vault columns. e2ee_key = base64(iv 12 || AES-GCM(file key 32) 48);
-- e2ee_iv = base64 of the 12-byte IV the file itself was encrypted with.
alter table public.trip_documents
  add column if not exists e2ee_version smallint check (e2ee_version is null or e2ee_version = 1),
  add column if not exists e2ee_key text,
  add column if not exists e2ee_iv text;

alter table public.trip_documents drop constraint if exists trip_documents_e2ee_shape;
alter table public.trip_documents add constraint trip_documents_e2ee_shape check (
  (e2ee_version is null and e2ee_key is null and e2ee_iv is null)
  or (e2ee_version = 1 and e2ee_key is not null and e2ee_iv is not null and trip_id is null)
);

comment on column public.trip_documents.e2ee_version is
  'Set when the file is end-to-end encrypted with the owner''s backup key. Personal documents only (trip_id IS NULL): trip members could not open it.';

do $verify$
begin
  if has_table_privilege('anon', 'public.e2ee_backup_keys', 'SELECT')
     or has_table_privilege('anon', 'public.e2ee_backup_key_passkey_wraps', 'SELECT') then
    raise exception 'P1 failed: anon can read backup-key wraps';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.e2ee_backup_keys'::regclass
                  and polname = 'e2ee_backup_keys_owner') then
    raise exception 'P2 failed: owner policy missing';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.trip_documents'::regclass
                  and conname = 'trip_documents_e2ee_shape') then
    raise exception 'P3 failed: vault shape constraint missing';
  end if;
end
$verify$;
