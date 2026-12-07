# Messaging end-to-end encryption

Direct, match and group conversations are end-to-end encrypted. The server
stores ciphertext, public device keys and per-device wrapped conversation keys.
It cannot read messages, captions, shared cards or photos.

System threads (`conversations.system_kind`, e.g. the travel inbox) are written
by the server and stay plaintext.

## Design

| Piece | What | Where |
|---|---|---|
| Device key | ECDH P-256 via WebCrypto. The private key is **non-extractable** and stored in IndexedDB, so even our own JS cannot read its bytes. One per browser. | `src/lib/e2ee/keystore.ts`, `e2ee_devices` |
| Conversation key | Random AES-256 key per **epoch**. | `e2ee_conversation_epochs` |
| Key wrap | Authenticated ECDH: `HKDF(ECDH(eph,R) ‖ ECDH(S,R))` → AES-GCM. The HKDF info binds both public keys, the ephemeral and `conversation|epoch`. Only the holder of the sender's private key can produce a wrap the recipient accepts, and a wrap cannot be moved to another thread or epoch. (Same shape as HPKE auth mode, RFC 9180.) | `e2ee_key_wraps`, `crypto.ts` |
| Message | AES-256-GCM over `{content, metadata, attachments}`. AAD binds conversation, sender and epoch. `content` is `''` on the row. | `messages.ciphertext`, `messages.key_epoch` |
| Photo | Fresh AES-256-GCM key per file. The CDN stores ciphertext (`application/octet-stream`). The file key travels inside the encrypted message. | `useChatImageUpload.ts`, `chatImage.ts` |
| Trust | Trust on first use: each contact's device keys are pinned locally. A new key shows a "security code changed" banner. The 60-digit safety number can be compared in person, as in Signal. | `session.ts` pins, `EncryptionStatus.tsx` |

### Key distribution ("heal")

Runs when a thread opens and before each send (`src/lib/e2ee/session.ts`):

- **No epoch yet:** publish epoch 1 for all participant devices.
- **This device holds no key for the current epoch:** publish a new epoch, so a new device can send at once.
- **Current epoch was wrapped to a device that left or was revoked:** publish a new epoch (rotation).
- **An active participant device lacks a key:** wrap every epoch I hold for it. New devices and new members get history, as before encryption.

`e2ee_publish_epoch` takes an advisory lock and accepts only `max + 1`, so
exactly one client wins a race; the loser reloads.

### Server guarantees

- Trigger `trg_messages_e2ee_enforce` refuses plaintext user messages in a
  thread that has an epoch, so an old cached bundle cannot downgrade it.
- `notify_on_direct_message` previews encrypted rows as "🔒 New message". Before
  this change, 140 characters of every DM went to `notifications`,
  `dm_push_queue` and from there to push providers.
- RPCs check that the caller is a participant, that the wrapping device is the
  caller's own, and that every recipient device belongs to a participant.

## Threat model

**Protects against:** a database leak, a curious admin or service-role reader,
push-provider exposure, backups, and a server that substitutes a key. A key from
a non-participant is ignored client-side (test: `session.test.ts`, "server key
substitution").

**Does not protect against:**

- **The server shipping malicious JavaScript.** This limits every web E2EE
  product; it is why Signal has no web client. Mitigation path: subresource
  integrity plus a verify extension such as WhatsApp's Code Verify.
- **Metadata.** Who talks to whom, when, message type, reactions (emoji are
  plaintext), and read receipts.
- **A compromised device.** No per-message forward secrecy: an epoch key opens
  that whole epoch. Epochs rotate on every membership or device departure.
- **Group member impersonation.** Any member can forge a message as another
  member, because all members share the epoch key. Fix: per-message ECDSA
  signatures.

## Known limits

- **Search:** server search only finds legacy plaintext. In-thread search also
  matches decrypted messages loaded in the view.
- **History on a new device:** it appears once another participant's client
  runs heal (opens the thread). Signing out revokes the device and erases its
  key.
- **Departed members:** epochs wrapped only by a member who later left, and
  whom this browser never pinned, stay unreadable.
- **Admin access:** admins and moderation tools cannot read encrypted messages.
  A report flow must send the plaintext the reporter chooses to share.
- **Legacy messages:** messages from before rollout stay plaintext.

## Suggested next steps

1. **Report message:** the reporter attaches the decrypted text. Optionally add
   message franking, so the server can verify a report is genuine without
   reading other messages.
2. **Private realtime channels for typing indicators.** `typing-<conversationId>`
   is a public broadcast: anyone who knows the id can listen and spoof.
3. **Scoped realtime:** the `messages` and `conversation_participants`
   subscriptions are unfiltered, and every participant update refetches all
   conversations.
4. **Device list in settings:** show and revoke devices.
5. **Message signatures for groups** (see threat model).
6. **Rail preview:** decrypt the last message client-side instead of showing
   "Encrypted message".
7. **Disappearing messages** (TTL column plus a purge cron).
