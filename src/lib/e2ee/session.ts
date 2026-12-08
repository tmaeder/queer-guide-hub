/**
 * E2EE session: this browser's device key, per-conversation keys, key
 * distribution ("heal"), and contact key pinning. Module-level caches so the
 * several mounted useMessaging instances share one device and one key set.
 *
 * Heal rules (run when a conversation opens and before a send):
 *  - no epoch yet                         → publish epoch 1 for all participant devices
 *  - I hold no key for the current epoch  → publish current+1 (new device can send at once)
 *  - current epoch wrapped to a device that
 *    left / was revoked                    → publish current+1 (rotation)
 *  - an active participant device lacks a
 *    wrap of an epoch I hold               → wrap it for them (new device / new member)
 */
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import {
  decryptJson,
  encryptJson,
  exportPublicKey,
  frankingTag,
  generateDeviceKeyPair,
  generateSigningKeyPair,
  messageAad,
  newConversationKey,
  newFrankingKey,
  sign,
  signedData,
  unwrapConversationKey,
  verify,
  wrapConversationKey,
  type ConversationKey,
} from './crypto';
import {
  deleteDevice,
  loadDevice,
  loadPins,
  saveDevice,
  savePins,
  type Pin,
  type StoredDevice,
} from './keystore';

interface DeviceRow {
  id: string;
  user_id: string;
  public_key: string;
  revoked_at: string | null;
}

interface ConvKeys {
  epochs: Map<number, ConversationKey>;
  /** Highest epoch published on the server (null = never encrypted). */
  current: number | null;
}

/** Plaintext carried inside messages.ciphertext. */
export interface E2EEPayload {
  c: string;
  m?: Record<string, unknown> | null;
  a?: Record<string, unknown>[] | null;
  /** Franking key: lets the recipient prove this text in a report. */
  f?: string;
}

/** Signed envelope: `b` is the JSON of an E2EEPayload, signed by device `d`. */
interface SignedPayload {
  v: 2;
  b: string;
  d: string;
  s: string;
}

const devices = new Map<string, Promise<StoredDevice>>();
const convKeys = new Map<string, Promise<ConvKeys>>();
const heals = new Map<string, Promise<boolean>>();
const listeners = new Set<() => void>();

/** Subscribe to trust or key changes (pins, new epochs). Returns unsubscribe. */
export function onTrustChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const notify = () => listeners.forEach((fn) => fn());

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

// ── device ─────────────────────────────────────────────────────────────────

export function ensureDevice(userId: string): Promise<StoredDevice> {
  const cached = devices.get(userId);
  if (cached) return cached;
  const p = (async () => {
    const stored = await loadDevice(userId);
    if (stored) {
      const { data, error } = await untypedFrom('e2ee_devices')
        .select('id, revoked_at')
        .eq('id', stored.id)
        .maybeSingle();
      // Only a definite "gone/revoked" answer replaces the key; a network
      // error must not mint a new device (that would orphan our history).
      if (error) return stored;
      if (data && !data.revoked_at) return withSigningKey(userId, stored);
    }
    const pair = await generateDeviceKeyPair();
    const publicKey = await exportPublicKey(pair.publicKey);
    const id = await must(untypedRpc<string>('e2ee_register_device', { p_public_key: publicKey }));
    const device = await withSigningKey(userId, { id, publicKey, privateKey: pair.privateKey });
    await saveDevice(userId, device);
    // Our own new key must not raise "a new device was added to your account".
    const pins = loadPins(userId);
    if (pins[userId]) {
      pins[userId] = { ...pins[userId], keys: [...pins[userId].keys, publicKey] };
      savePins(userId, pins);
    }
    return device;
  })();
  devices.set(userId, p);
  p.catch(() => devices.delete(userId));
  return p;
}

/**
 * Give a device a signing key (new devices, and devices made before message
 * signatures). The server must accept the key before we use it, or we would
 * sign with a key nobody can check. On failure the device sends unsigned and
 * tries again on the next load.
 */
async function withSigningKey(userId: string, d: StoredDevice): Promise<StoredDevice> {
  if (d.signingKey && d.signingPublic) return d;
  try {
    const pair = await generateSigningKeyPair();
    const signingPublic = await exportPublicKey(pair.publicKey);
    await must(
      untypedRpc('e2ee_set_signing_key', { p_device: d.id, p_signing_key: signingPublic }),
    );
    const next = { ...d, signingKey: pair.privateKey, signingPublic };
    await saveDevice(userId, next);
    return next;
  } catch {
    return d;
  }
}

/**
 * Every sign-out: drop the in-memory device and conversation keys. The stored
 * private key stays in IndexedDB (non-extractable), so signing back in on this
 * browser reuses it: no new device, no "security code changed" for contacts.
 */
export function clearSessionKeys(userId: string): void {
  devices.delete(userId);
  convKeys.clear();
  heals.clear();
}

/**
 * Sign-out on a shared computer: revoke this browser's device and erase its
 * private key. The next sign-in here makes a new key, which contacts see as a
 * changed security code, and history comes back only once another participant
 * re-shares it. So this is opt-in at sign-out, not the default (2026-12-08):
 * erasing on every sign-out raised that warning for routine use and taught
 * members to dismiss it.
 */
export async function forgetDevice(userId: string): Promise<void> {
  const stored = await loadDevice(userId).catch(() => undefined);
  if (stored)
    await untypedRpc('e2ee_revoke_device', { p_device: stored.id }).catch(() => undefined);
  await deleteDevice(userId).catch(() => undefined);
  clearSessionKeys(userId);
}

// ── trust (TOFU pins) ──────────────────────────────────────────────────────

function updatePins(me: string, byUser: Map<string, string[]>) {
  const pins = loadPins(me);
  let dirty = false;
  for (const [uid, keys] of byUser) {
    const pin = pins[uid];
    if (!pin) {
      pins[uid] = { keys, verified: false, changed: false };
      dirty = true;
    } else if (keys.some((k) => !pin.keys.includes(k))) {
      // A key we never saw: could be a new phone — or a server-inserted key.
      pins[uid] = { ...pin, keys, verified: false, changed: true };
      dirty = true;
    } else if (pin.keys.length !== keys.length) {
      pins[uid] = { ...pin, keys }; // a device was removed: not an attack vector
      dirty = true;
    }
  }
  if (dirty) {
    savePins(me, pins);
    notify();
  }
}

export function getPins(me: string): Record<string, Pin> {
  return loadPins(me);
}

export function setVerified(me: string, userId: string, verified: boolean) {
  const pins = loadPins(me);
  if (!pins[userId]) return;
  pins[userId] = { ...pins[userId], verified, changed: false };
  savePins(me, pins);
  notify();
}

export function acknowledgeChange(me: string, userId: string) {
  const pins = loadPins(me);
  if (!pins[userId]) return;
  pins[userId] = { ...pins[userId], changed: false };
  savePins(me, pins);
  notify();
}

// ── conversation keys ──────────────────────────────────────────────────────

async function conversationMeta(convId: string) {
  const [conv, parts] = await Promise.all([
    must(untypedFrom('conversations').select('system_kind').eq('id', convId).maybeSingle()),
    must(untypedFrom('conversation_participants').select('user_id').eq('conversation_id', convId)),
  ]);
  return {
    system: !!(conv as { system_kind?: string | null } | null)?.system_kind,
    participants: new Set(((parts as { user_id: string }[]) ?? []).map((p) => p.user_id)),
  };
}

function loadKeys(me: string, convId: string): Promise<ConvKeys> {
  const cached = convKeys.get(convId);
  if (cached) return cached;
  const p = (async (): Promise<ConvKeys> => {
    const device = await ensureDevice(me);
    const [epochRows, wraps, meta] = await Promise.all([
      must(untypedFrom('e2ee_conversation_epochs').select('epoch').eq('conversation_id', convId)),
      must(
        untypedFrom('e2ee_key_wraps')
          .select('epoch, wrapper_device_id, wrapped_key')
          .eq('conversation_id', convId)
          .eq('recipient_device_id', device.id),
      ),
      conversationMeta(convId),
    ]);
    const epochsList = ((epochRows as { epoch: number }[]) ?? []).map((r) => r.epoch);
    const current = epochsList.length ? Math.max(...epochsList) : null;
    const wrapList =
      (wraps as { epoch: number; wrapper_device_id: string; wrapped_key: string }[]) ?? [];
    const wrapperIds = [...new Set(wrapList.map((w) => w.wrapper_device_id))];
    const wrappers = new Map<string, DeviceRow>();
    if (wrapperIds.length) {
      const rows = await must(
        untypedFrom('e2ee_devices')
          .select('id, user_id, public_key, revoked_at')
          .in('id', wrapperIds),
      );
      for (const r of (rows as DeviceRow[]) ?? []) wrappers.set(r.id, r);
    }
    const pinnedKeys = new Set(Object.values(loadPins(me)).flatMap((p) => p.keys));

    const epochs = new Map<number, ConversationKey>();
    for (const w of wrapList) {
      const wrapper = wrappers.get(w.wrapper_device_id);
      if (!wrapper) continue;
      // The key we ENCRYPT with must come from a current participant (or us):
      // otherwise a server-made account could hand us a key it knows. Older
      // epochs (read-only) may also come from a pinned device of a member who
      // has since left. ponytail: a departed member who was never pinned here
      // leaves their epochs unreadable; re-wrap on departure if groups need it.
      const trusted =
        wrapper.user_id === me ||
        meta.participants.has(wrapper.user_id) ||
        (w.epoch !== current && pinnedKeys.has(wrapper.public_key));
      if (!trusted) continue;
      try {
        epochs.set(
          w.epoch,
          await unwrapConversationKey({
            wrapped: w.wrapped_key,
            recipientPrivate: device.privateKey,
            recipientPublic: device.publicKey,
            senderPublic: wrapper.public_key,
            context: `${convId}|${w.epoch}`,
          }),
        );
      } catch {
        // forged or corrupt wrap: ignore it; heal may rotate past it
      }
    }
    return { epochs, current };
  })();
  convKeys.set(convId, p);
  p.catch(() => convKeys.delete(convId));
  return p;
}

const invalidate = (convId: string) => convKeys.delete(convId);

async function publish(
  me: string,
  convId: string,
  epoch: number,
  key: ConversationKey,
  targets: DeviceRow[],
) {
  const device = await ensureDevice(me);
  const wraps = await Promise.all(
    targets.map(async (d) => ({
      recipient_device_id: d.id,
      wrapped_key: await wrapConversationKey({
        raw: key.raw,
        senderPrivate: device.privateKey,
        senderPublic: device.publicKey,
        recipientPublic: d.public_key,
        context: `${convId}|${epoch}`,
      }),
    })),
  );
  await must(
    untypedRpc('e2ee_publish_epoch', {
      p_conversation: convId,
      p_epoch: epoch,
      p_device: device.id,
      p_wraps: wraps,
    }),
  );
  convKeys.delete(convId);
  notify(); // the thread is now (or newly) encrypted: refresh lock badges
}

/**
 * Bring the conversation's keys up to date. Returns false for threads that are
 * not end-to-end encrypted (system threads). Concurrent calls share one run.
 */
export function heal(me: string, convId: string): Promise<boolean> {
  const running = heals.get(convId);
  if (running) return running;
  const p = runHeal(me, convId).finally(() => heals.delete(convId));
  heals.set(convId, p);
  return p;
}

async function runHeal(me: string, convId: string, attempt = 0): Promise<boolean> {
  const meta = await conversationMeta(convId);
  if (meta.system) return false;
  const device = await ensureDevice(me);
  const keys = await loadKeys(me, convId);

  const active =
    ((await must(
      untypedFrom('e2ee_devices')
        .select('id, user_id, public_key, revoked_at')
        .in('user_id', [...meta.participants])
        .is('revoked_at', null),
    )) as DeviceRow[]) ?? [];
  if (!active.some((d) => d.id === device.id)) active.push({ ...devRow(me, device) });

  const byUser = new Map<string, string[]>();
  for (const d of active) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d.public_key]);
  updatePins(me, byUser);

  try {
    const holdsCurrent = keys.current !== null && keys.epochs.has(keys.current);
    if (keys.current === null || !holdsCurrent) {
      await publish(me, convId, (keys.current ?? 0) + 1, await newConversationKey(), active);
      invalidate(convId);
      return true;
    }

    const existing =
      ((await must(
        untypedFrom('e2ee_key_wraps')
          .select('epoch, recipient_device_id')
          .eq('conversation_id', convId),
      )) as { epoch: number; recipient_device_id: string }[]) ?? [];
    const activeIds = new Set(active.map((d) => d.id));
    const stale = existing.some(
      (w) => w.epoch === keys.current && !activeIds.has(w.recipient_device_id),
    );
    if (stale) {
      await publish(me, convId, keys.current + 1, await newConversationKey(), active);
      invalidate(convId);
      return true;
    }

    const have = new Set(existing.map((w) => `${w.epoch}|${w.recipient_device_id}`));
    const missing: { epoch: number; recipient_device_id: string; wrapped_key: string }[] = [];
    for (const [epoch, key] of keys.epochs) {
      for (const d of active) {
        if (have.has(`${epoch}|${d.id}`)) continue;
        missing.push({
          epoch,
          recipient_device_id: d.id,
          wrapped_key: await wrapConversationKey({
            raw: key.raw,
            senderPrivate: device.privateKey,
            senderPublic: device.publicKey,
            recipientPublic: d.public_key,
            context: `${convId}|${epoch}`,
          }),
        });
      }
    }
    for (let i = 0; i < missing.length; i += 500) {
      await must(
        untypedRpc('e2ee_add_wraps', {
          p_conversation: convId,
          p_device: device.id,
          p_wraps: missing.slice(i, i + 500),
        }),
      );
    }
    return true;
  } catch (error) {
    // Another participant published the same epoch first: reload and retry once.
    if (
      attempt === 0 &&
      String((error as { message?: string })?.message).includes('e2ee_epoch_conflict')
    ) {
      invalidate(convId);
      return runHeal(me, convId, 1);
    }
    throw error;
  }
}

/**
 * Share keys this browser holds with participant devices that lack them, in
 * every conversation (not just the open one). A message sent to someone who
 * had no device yet is wrapped only for the sender; without this the recipient
 * waited until the sender reopened that exact thread. Never registers a device.
 * Returns how many conversations were healed.
 */
export async function shareMissingKeys(me: string): Promise<number> {
  const device = await loadDevice(me).catch(() => undefined);
  if (!device) return 0;
  const rows =
    ((await must(
      untypedRpc<{ conversation_id: string }[]>('e2ee_conversations_to_share', {
        p_device: device.id,
      }),
    )) as { conversation_id: string }[]) ?? [];
  let healed = 0;
  for (const { conversation_id } of rows) {
    if (await heal(me, conversation_id).catch(() => false)) healed++;
  }
  return healed;
}

/**
 * Give a member their first message device at sign-in, not on first opening
 * messages. Until a member has a device, messages to them are wrapped only for
 * the sender and stay locked until the sender comes back online. Only when the
 * account has no active device anywhere: a further browser still registers on
 * first use, so contacts see no extra "security code changed" for browsers that
 * never message. Returns true if a device was created.
 */
export async function ensureFirstDevice(me: string): Promise<boolean> {
  try {
    if (await loadDevice(me)) return false;
    const { data, error } = await untypedFrom('e2ee_devices')
      .select('id')
      .eq('user_id', me)
      .is('revoked_at', null);
    // An error is not "no devices": never mint a key on a failed read.
    if (error || !Array.isArray(data) || data.length > 0) return false;
    await ensureDevice(me);
    return true;
  } catch {
    // No IndexedDB (some private modes) or the server refused: messaging
    // handles that when it is opened.
    return false;
  }
}

/**
 * A realtime signal that a conversation's keys changed (a new epoch or a new
 * wrap): drop the cached keys and tell listeners, so locked
 * messages retry now.
 */
export function keysChanged(convId: string): void {
  invalidate(convId);
  notify();
}

const devRow = (me: string, d: StoredDevice): DeviceRow => ({
  id: d.id,
  user_id: me,
  public_key: d.publicKey,
  revoked_at: null,
});

// ── messages ───────────────────────────────────────────────────────────────

/** Encrypt a message for the conversation's current epoch, or null for plaintext threads. */
export async function encryptMessage(
  me: string,
  convId: string,
  payload: E2EEPayload,
): Promise<{
  ciphertext: string;
  key_epoch: number;
  franking_tag: string;
  franking_key: string;
  signed: boolean;
} | null> {
  if (!(await heal(me, convId))) return null;
  const device = await ensureDevice(me);
  const keys = await loadKeys(me, convId);
  const epoch = keys.current;
  const key = epoch !== null ? keys.epochs.get(epoch) : undefined;
  if (epoch === null || !key) throw new Error('e2ee_no_key');
  const f = newFrankingKey();
  const aad = messageAad(convId, me, epoch);
  const inner: E2EEPayload = { ...payload, f };
  let value: E2EEPayload | SignedPayload = inner;
  if (device.signingKey) {
    const b = JSON.stringify(inner);
    value = {
      v: 2,
      b,
      d: device.id,
      s: await sign(device.signingKey, signedData(aad, device.id, b)),
    };
  }
  return {
    ciphertext: await encryptJson(key.key, value, aad),
    key_epoch: epoch,
    franking_tag: await frankingTag(f, convId, me, payload.c),
    franking_key: f,
    signed: !!device.signingKey,
  };
}

export type E2EEState = 'ok' | 'pending' | 'failed';

/** Decrypt a row. Plaintext (legacy/system) rows pass through unchanged. */
export async function decryptRow<
  T extends {
    conversation_id: string;
    sender_id: string;
    content: string;
    ciphertext?: string | null;
    key_epoch?: number | null;
    metadata: Record<string, unknown> | null;
    attachments: Record<string, unknown>[] | null;
  },
>(me: string, row: T): Promise<T & { e2ee?: E2EEState; franking_key?: string; signed?: boolean }> {
  if (!row.ciphertext || row.key_epoch == null) return row;
  try {
    let keys = await loadKeys(me, row.conversation_id);
    if (!keys.epochs.has(row.key_epoch)) {
      invalidate(row.conversation_id); // the wrap may have arrived since we loaded
      keys = await loadKeys(me, row.conversation_id);
    }
    const key = keys.epochs.get(row.key_epoch);
    if (!key) return { ...row, content: '', e2ee: 'pending' };
    const aad = messageAad(row.conversation_id, row.sender_id, row.key_epoch);
    const raw = await decryptJson<E2EEPayload | SignedPayload>(key.key, row.ciphertext, aad);
    let p: E2EEPayload;
    let signed = false;
    if ((raw as SignedPayload).v === 2) {
      const env = raw as SignedPayload;
      if (!(await verifySender(me, row.sender_id, env.d, signedData(aad, env.d, env.b), env.s))) {
        return { ...row, content: '', e2ee: 'failed' };
      }
      p = JSON.parse(env.b) as E2EEPayload;
      signed = true;
    } else {
      p = raw as E2EEPayload;
    }
    const content = typeof p.c === 'string' ? p.c : '';
    // A sender whose tag does not match the text could never be reported:
    // treat it like a broken message rather than showing unreportable text.
    const tag = (row as { franking_tag?: string | null }).franking_tag;
    if (
      tag &&
      (!p.f || (await frankingTag(p.f, row.conversation_id, row.sender_id, content)) !== tag)
    ) {
      return { ...row, content: '', e2ee: 'failed' };
    }
    return {
      ...row,
      content,
      metadata: p.m ?? null,
      attachments: p.a ?? null,
      franking_key: p.f,
      signed,
      e2ee: 'ok',
    };
  } catch {
    return { ...row, content: '', e2ee: 'failed' };
  }
}

/**
 * Last-message text for the inbox rail, decrypted here (the server only has
 * ciphertext). Returns conversation id → text for messages this device can
 * open. Never registers a device: a browser without a key just keeps the
 * "Encrypted message" label.
 */
export async function decryptPreviews(
  me: string,
  conversationIds: string[],
): Promise<Record<string, string>> {
  if (!conversationIds.length || !(await loadDevice(me).catch(() => undefined))) return {};
  const convs =
    ((await must(
      untypedFrom('conversations').select('id, last_message_id').in('id', conversationIds),
    )) as { id: string; last_message_id: string | null }[]) ?? [];
  const messageIds = convs.map((c) => c.last_message_id).filter((id): id is string => !!id);
  if (!messageIds.length) return {};
  const rows =
    ((await must(
      untypedFrom('messages')
        .select(
          'conversation_id, sender_id, content, ciphertext, key_epoch, metadata, attachments, franking_tag, deleted_at',
        )
        .in('id', messageIds),
    )) as (Parameters<typeof decryptRow>[1] & { deleted_at: string | null })[]) ?? [];
  const out: Record<string, string> = {};
  await Promise.all(
    rows.map(async (row) => {
      if (row.deleted_at || !row.ciphertext) return;
      const opened = await decryptRow(me, row);
      if (opened.e2ee === 'ok' && opened.content) out[row.conversation_id] = opened.content;
    }),
  );
  return out;
}

const signers = new Map<
  string,
  Promise<{ user_id: string; public_key: string; signing_key: string | null } | null>
>();

/**
 * Check a message signature: the signing device must belong to the sender and
 * its key must match the one this browser pinned for that device. A changed
 * key fails the message and raises "security code changed".
 */
async function verifySender(
  me: string,
  senderId: string,
  deviceId: string,
  data: string,
  signature: string,
): Promise<boolean> {
  let p = signers.get(deviceId);
  if (!p) {
    p = must(
      untypedFrom('e2ee_devices')
        .select('user_id, public_key, signing_key')
        .eq('id', deviceId)
        .maybeSingle(),
    ) as Promise<{ user_id: string; public_key: string; signing_key: string | null } | null>;
    signers.set(deviceId, p);
    p.catch(() => signers.delete(deviceId));
  }
  const d = await p;
  if (!d?.signing_key || d.user_id !== senderId) return false;
  const pins = loadPins(me);
  const pin = pins[senderId];
  const pinned = pin?.signing?.[d.public_key];
  if (pinned && pinned !== d.signing_key) {
    pins[senderId] = { ...pin, verified: false, changed: true };
    savePins(me, pins);
    notify();
    return false;
  }
  if (!(await verify(d.signing_key, data, signature))) return false;
  if (pin && !pinned) {
    pins[senderId] = { ...pin, signing: { ...pin.signing, [d.public_key]: d.signing_key } };
    savePins(me, pins);
  }
  return true;
}

/** Is this conversation end-to-end encrypted (has a published key)? */
/**
 * Whether this browser can hold a message key at all. False when IndexedDB is
 * unavailable (some private-browsing modes) or the server refused the device:
 * new chats from here then go unencrypted, and the chat header says so.
 */
export async function canEncrypt(me: string): Promise<boolean> {
  try {
    await ensureDevice(me);
    return true;
  } catch {
    return false;
  }
}

export async function isEncrypted(me: string, convId: string): Promise<boolean> {
  const keys = await loadKeys(me, convId);
  return keys.current !== null;
}

/** Active device keys of the given users, for the safety-number dialog. */
export async function deviceKeys(userIds: string[]): Promise<Map<string, string[]>> {
  const rows =
    ((await must(
      untypedFrom('e2ee_devices')
        .select('user_id, public_key')
        .in('user_id', userIds)
        .is('revoked_at', null),
    )) as { user_id: string; public_key: string }[]) ?? [];
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.user_id, [...(out.get(r.user_id) ?? []), r.public_key]);
  return out;
}

// ── own devices (settings) ─────────────────────────────────────────────────

export interface OwnDevice {
  id: string;
  createdAt: string;
  /** Short fingerprint of the public key, to tell devices apart. */
  keyId: string;
  thisDevice: boolean;
}

/** Short, readable fingerprint of a public key: 4 groups of 4 hex characters. */
export async function keyFingerprint(publicKey: string): Promise<string> {
  const hash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(publicKey)),
  );
  const hex = [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.match(/.{4}/g)!.join(' ').toUpperCase();
}

/**
 * The signed-in user's active message devices, newest first. Does NOT register
 * this browser: visiting settings must not mint a key.
 */
export async function listOwnDevices(me: string): Promise<OwnDevice[]> {
  const [rows, local] = await Promise.all([
    must(
      untypedFrom('e2ee_devices')
        .select('id, public_key, created_at')
        .eq('user_id', me)
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
    ),
    loadDevice(me).catch(() => undefined),
  ]);
  return Promise.all(
    ((rows as { id: string; public_key: string; created_at: string }[]) ?? []).map(async (r) => ({
      id: r.id,
      createdAt: r.created_at,
      keyId: await keyFingerprint(r.public_key),
      thisDevice: r.id === local?.id,
    })),
  );
}

/**
 * Revoke one of the user's devices. It stops receiving keys for new messages;
 * the next key sync in each conversation rotates past it. Revoking this
 * browser's own device is sign-out's job (forgetDevice), so it is refused here.
 */
export async function revokeOwnDevice(me: string, deviceId: string): Promise<void> {
  const local = await loadDevice(me).catch(() => undefined);
  if (local?.id === deviceId) throw new Error('use sign out to remove this browser');
  await must(untypedRpc('e2ee_revoke_device', { p_device: deviceId }));
  convKeys.clear();
  notify();
}

/** Test hook: drop module caches. */
export function __resetE2EE() {
  devices.clear();
  convKeys.clear();
  heals.clear();
  signers.clear();
}
