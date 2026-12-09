# Backup key and the encrypted document vault

Decided 2026-12-09: the document vault is end-to-end encrypted, recovered
through a **backup key**; the backup key is unlocked by a **passkey, with a
passphrase fallback**. The same key is meant to carry message-history backup
later; that part is not built yet.

## The key

- 32 random bytes made in the browser (`src/lib/e2ee/backupKey.ts`).
- On a device: a **non-extractable** AES-GCM `CryptoKey` in IndexedDB
  (`qg-backup`). Our own code cannot read its bytes.
- On the server, only wrapped (`e2ee_backup_keys`, `e2ee_backup_key_passkey_wraps`,
  owner-only RLS plus the two-factor restrictive policy):
  - **passphrase**: PBKDF2-SHA256, 600,000 rounds, 16-byte salt → AES-256-GCM.
    The table CHECK refuses fewer rounds. Minimum 12 characters, or a
    generated 150-bit one.
  - **passkey**: WebAuthn PRF output for a per-wrap 32-byte salt →
    HKDF-SHA256 → AES-256-GCM. One row per passkey.
- Every wrap binds `qg-backup/v1 | user id | passphrase` or
  `… | prf | credential id` as AES-GCM additional data, so a wrap cannot be
  moved to another member or another passkey.

Adding a passkey later needs the passphrase, because the cached key cannot be
read out to wrap again. Shared-computer sign-out erases the cached key with
the message key.

## The vault

- **Personal documents** (`trip_id IS NULL`) uploaded while the key is
  unlocked: a fresh file key per document encrypts the file (AES-256-GCM,
  AAD `file | doc id`); the file key is sealed by the backup key (AAD
  `file-key | doc id`) into `trip_documents.e2ee_key`. Storage holds only
  ciphertext as `application/octet-stream`. `e2ee_version = 1`.
- **Trip documents are not encrypted**: trip members must open them, and
  they have no copy of the owner's key. The CHECK `trip_documents_e2ee_shape`
  refuses an encrypted row with a `trip_id`.
- **Not encrypted, and the upload dialog says so:** title, type, expiry date,
  notes, file size and original content type (push reminders read the expiry).
- **Auto-fill is off for encrypted uploads**: it sends the image to a
  server-side reader.
- Opening: signed URL → fetch ciphertext → decrypt in the browser → `blob:`
  URL, revoked after a minute.

## What it does not protect

- Loss of every passkey **and** the passphrase: the documents are gone, for
  the member and for us. The settings card says so before setup.
- The server shipping malicious JavaScript, the limit of all web E2EE (see
  `docs/architecture/messaging-e2ee.md`).
- A weak chosen passphrase against someone holding a database copy: PBKDF2
  slows guessing, it does not stop it. The generated option avoids this.
- Documents uploaded before the key was set up stay readable by the service.

## Known limits

- PRF support varies by browser and authenticator; `evaluatePrf` returns
  `null` and the UI falls back to the passphrase. Passkeys registered before
  2026-12-09 were created without the PRF extension request and may not
  support it.
- No passphrase change or key rotation yet.
