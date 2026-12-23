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
| Signature | ECDSA P-256 signing key per device (private half non-extractable, IndexedDB; public half `e2ee_devices.signing_key`, set once via `e2ee_set_signing_key`). Each message body is signed over `conversation, sender, epoch, device` and the signature travels inside the ciphertext. The recipient checks that the signing device belongs to the sender and that its key matches the one pinned for that device. A bad signature shows as "could not be opened"; an unsigned message in a group shows "Sender not verified". | `crypto.ts` `sign`/`verify`, `session.ts` `verifySender` |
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
- Since 99991798027290–99991798027299 neither table stores message text.
  `dm_push_queue` holds recipient, conversation and message ids (`message_id`
  cascades when the message is deleted or expires). `claim_dm_push_batch()`
  builds the push text at send time and drops the push if the recipient turned
  push off, is in do-not-disturb, muted or left the conversation, or the
  message is gone; discreet recipients get no name and no text. DM rows in
  `notifications` say "New message". `purge_expired_messages()` deletes
  processed queue rows after 24 h and unprocessed rows after 7 days. Rollback
  bodies: `docs/architecture/dm-push-rollback.sql`.
- RPCs check that the caller is a participant, that the wrapping device is the
  caller's own, and that every recipient device belongs to a participant.

## Reporting a message (message franking)

Moderators cannot read encrypted chats, so a report carries the one message the
reporter chooses to share. Franking makes that text verifiable
(`99991796663892_message_reports.sql`):

- **Send:** the sender picks a random franking key `fk`, puts it inside the
  encrypted payload, and stores
  `franking_tag = HMAC-SHA256(fk, "<conversation>|<sender>|<content>")` on the
  row. The tag is public but useless without `fk`.
- **Receive:** the recipient recomputes the tag. On a mismatch the message shows
  as "could not be opened", so a sender cannot send text that can never be
  reported.
- **Report:** the reporter sends the text and `fk` to `report_message`, which
  recomputes the HMAC with pgcrypto. A match proves this sender sent this text.
  The reporter cannot invent text, and the sender cannot deny it.

The tag survives deletion. Messages from before encryption are verified from the
server's own copy. A report lands in the Reports queue (`moderation_flags`,
`/admin/governance`) with the text, the sender, the time, and one of four
verification labels: `franking`, `server_plaintext`, `unverified`, `none`.

A trigger stops direct inserts into `moderation_flags` from faking the reporter
or the evidence. Client and SQL share one HMAC test vector, asserted in
`crypto.test.ts` and in the migration's P3.

**Context (`99991796670858_message_report_context.sql`):** the reporter can tick
"Include the N messages before this one" (up to 5). Each is verified like the
reported message, must be earlier in the same conversation, and is stored
oldest first under `evidence.context`. Moderators see each with its own label.
Context is off by default: it shares other people's messages, including the
reporter's own.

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
- **Unsigned messages in groups.** Messages from before signatures, or from a
  device whose key the server has not accepted yet, carry no signature. In
  groups they are labelled "Sender not verified" rather than refused.
- **First sight of a signing key.** Signing keys are pinned per device on
  first use and are not part of the safety number, so a key the server swaps
  before this browser ever saw that device is not caught.

## Known limits

- **Search:** server search only finds legacy plaintext. In-thread search also
  matches decrypted messages loaded in the view, and inbox search matches
  decrypted rail previews.
- **Inbox rail preview:** the browser decrypts each conversation's last message
  (`decryptPreviews`, `useDecryptedPreviews`). A browser with no device key yet,
  or without the key for that epoch, shows "Encrypted message". Push
  notifications stay "🔒 New message": they are built server-side.
- **History on a new device:** it appears once another participant's client
  runs heal (opens the thread). Signing out revokes the device and erases its
  key.
- **Departed members:** epochs wrapped only by a member who later left, and
  whom this browser never pinned, stay unreadable.
- **Admin access:** admins and moderation tools cannot read encrypted messages.
  Only reported messages reach moderators (see above).
- **Reports:** the reported message plus at most 5 earlier ones, only if the
  reporter opts in. Photos are reported by caption only. Deleted messages cannot be reported from the UI,
  because the client drops the text on delete.
- **Legacy messages:** messages from before rollout stay plaintext.
- **Realtime scope:** message, read-receipt and conversation changes are
  subscribed per conversation (`conversation_id=in.(…)`, 100 ids per filter).
  Reactions have no conversation id, so that feed stays table-wide; the
  client ignores reactions on messages it has not loaded.

## Disappearing messages

A conversation can carry a message timer: off, 24 hours, 7 days or 90 days
(`conversations.message_ttl_seconds`).

**Match (dating) threads start at 7 days** (`trg_conversations_default_match_ttl`,
migration `99991796755206`): only new threads, only when no value was chosen,
and either participant can change or turn it off. The chat explains the default
until someone changes it.

- **Server-stamped expiry.** A BEFORE INSERT trigger sets
  `messages.expires_at = created_at + timer`. The client cannot set or move
  it: the insert trigger overrides any value and `messages_guard_update`
  keeps it on edit. Changing the timer does not touch messages already sent.
- **Unreadable at once.** The messages SELECT policy hides rows past
  `expires_at`, so an expired message stops loading and stops arriving
  over realtime before the purge runs. The open chat drops it on a timer
  (`useUnexpired`).
- **Purged.** Cron `purge_expired_messages` (`*/5`, registered in
  `admin_automations`) hard-deletes expired rows, ciphertext included;
  reactions cascade, replies keep their row with the original shown as
  gone (`reply_to_id` is `ON DELETE SET NULL`), and `last_message_id` is
  re-pointed at the newest surviving message.
- **Who changes it.** Only through `set_conversation_message_ttl()`: any
  participant of a direct or match thread, only admins of a group, nobody
  in a system thread. A direct UPDATE of the column raises
  `message_ttl_rpc_only` (the conversations UPDATE policy would otherwise let
  any participant write it). Each change posts a plaintext system notice
  (`metadata.kind = 'message_ttl'`) so everyone sees who set what.
- **Not covered.** A reported message keeps its evidence in the report (the
  reporter shared it on purpose); screenshots and copies are outside our
  reach; the system notices themselves are plaintext metadata (a duration,
  never message content).
