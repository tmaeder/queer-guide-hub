/**
 * E2EE primitives — WebCrypto only, no dependencies.
 *
 *   device key   ECDH P-256, private half non-extractable
 *   key wrap     authenticated ECDH: HKDF(ECDH(eph, R) || ECDH(S, R)) → AES-256-GCM,
 *                info binds both public keys + the ephemeral + conversation/epoch,
 *                so only a holder of the sender device's private key can produce
 *                a wrap the recipient accepts, and a wrap cannot be replayed into
 *                another conversation or epoch (HPKE auth-mode shape, RFC 9180).
 *   message      AES-256-GCM, random 96-bit IV, AAD binds conversation + sender + epoch
 *   files        fresh AES-256-GCM key per file, carried inside the message payload
 *   signature    ECDSA P-256 / SHA-256 per device, over the message body + its
 *                context, carried inside the ciphertext. Stops a member who holds
 *                the shared epoch key from writing as another member.
 *
 * See docs/architecture/messaging-e2ee.md for the threat model.
 */

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;
const VERSION = 'qg-e2ee/v1';
const enc = new TextEncoder();
const dec = new TextDecoder();
/** WebCrypto wants ArrayBuffer-backed views (not SharedArrayBuffer). */
type Bytes = Uint8Array<ArrayBuffer>;

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromB64(b64: string): Bytes {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const rand = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export function generateDeviceKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(ECDH, false, ['deriveBits']) as Promise<CryptoKeyPair>;
}

export function generateSigningKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(ECDSA, false, ['sign', 'verify']) as Promise<CryptoKeyPair>;
}

/** What a message signature covers: the AAD context, the signing device and the body. */
export const signedData = (aad: string, deviceId: string, body: string) =>
  `${VERSION}|sig|${aad}|${deviceId}|${body}`;

export async function sign(privateKey: CryptoKey, data: string): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.sign(SIGN, privateKey, enc.encode(data))));
}

/** False for a bad signature or a malformed key; never throws. */
export async function verify(publicKey: string, data: string, signature: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('raw', fromB64(publicKey), ECDSA, false, ['verify']);
    return await crypto.subtle.verify(SIGN, key, fromB64(signature), enc.encode(data));
  } catch {
    return false;
  }
}

export async function exportPublicKey(key: CryptoKey): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

function importPublicKey(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(b64), ECDH, true, []);
}

async function ecdh(priv: CryptoKey, pub: CryptoKey): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256));
}

async function wrapAesKey(ikm: Bytes, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const wrapInfo = (context: string, eph: string, sender: string, recipient: string) =>
  `${VERSION}|wrap|${context}|${eph}|${sender}|${recipient}`;

/** A conversation key: raw bytes (kept in memory only, needed to re-wrap) + usable key. */
export interface ConversationKey {
  raw: Bytes;
  key: CryptoKey;
}

export async function newConversationKey(): Promise<ConversationKey> {
  return importConversationKey(rand(32));
}

async function importConversationKey(raw: Bytes): Promise<ConversationKey> {
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { raw, key };
}

/** Wrap `raw` from the sender device to one recipient device. `context` = `${conversationId}|${epoch}`. */
export async function wrapConversationKey(args: {
  raw: Bytes;
  senderPrivate: CryptoKey;
  senderPublic: string;
  recipientPublic: string;
  context: string;
}): Promise<string> {
  const recipient = await importPublicKey(args.recipientPublic);
  const eph = (await crypto.subtle.generateKey(ECDH, false, ['deriveBits'])) as CryptoKeyPair;
  const ephPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const ikm = concat(
    await ecdh(eph.privateKey, recipient),
    await ecdh(args.senderPrivate, recipient),
  );
  const k = await wrapAesKey(
    ikm,
    wrapInfo(args.context, toB64(ephPub), args.senderPublic, args.recipientPublic),
  );
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, args.raw));
  return toB64(concat(ephPub, iv, ct));
}

/** Throws if the wrap was not made by `senderPublic` for this device and context. */
export async function unwrapConversationKey(args: {
  wrapped: string;
  recipientPrivate: CryptoKey;
  recipientPublic: string;
  senderPublic: string;
  context: string;
}): Promise<ConversationKey> {
  const bytes = fromB64(args.wrapped);
  const ephPub = bytes.subarray(0, 65);
  const iv = bytes.subarray(65, 77);
  const ct = bytes.subarray(77);
  const eph = await importPublicKey(toB64(ephPub));
  const sender = await importPublicKey(args.senderPublic);
  const ikm = concat(
    await ecdh(args.recipientPrivate, eph),
    await ecdh(args.recipientPrivate, sender),
  );
  const k = await wrapAesKey(
    ikm,
    wrapInfo(args.context, toB64(ephPub), args.senderPublic, args.recipientPublic),
  );
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, ct));
  if (raw.length !== 32) throw new Error('bad conversation key');
  return importConversationKey(raw);
}

export const messageAad = (conversationId: string, senderId: string, epoch: number) =>
  `${VERSION}|msg|${conversationId}|${senderId}|${epoch}`;

export async function encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<string> {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(aad) },
    key,
    enc.encode(JSON.stringify(value)),
  );
  return toB64(concat(iv, new Uint8Array(ct)));
}

export async function decryptJson<T>(key: CryptoKey, b64: string, aad: string): Promise<T> {
  const bytes = fromB64(b64);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(aad) },
    key,
    bytes.subarray(12),
  );
  return JSON.parse(dec.decode(pt)) as T;
}

/** Encrypt a file with a fresh key; the key goes inside the (encrypted) message payload. */
export async function encryptBlob(data: ArrayBuffer): Promise<{ bytes: Bytes; key: string }> {
  const raw = rand(32);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  return { bytes: concat(iv, ct), key: toB64(raw) };
}

export async function decryptBlob(bytes: Bytes, keyB64: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', fromB64(keyB64), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12) },
    key,
    bytes.subarray(12),
  );
}

/**
 * Safety number for two users: 60 digits (12 groups of 5) both sides compute
 * identically. Each side's half is an iterated SHA-256 over its user id and its
 * sorted device keys (iteration slows fingerprint-collision search, as Signal does).
 */
export async function safetyNumber(
  a: { userId: string; keys: string[] },
  b: { userId: string; keys: string[] },
): Promise<string> {
  const half = async (s: { userId: string; keys: string[] }) => {
    let h: Bytes = enc.encode(`${VERSION}|fp|${s.userId}|${[...s.keys].sort().join(',')}`);
    for (let i = 0; i < 1024; i++) h = new Uint8Array(await crypto.subtle.digest('SHA-256', h));
    let digits = '';
    for (let i = 0; i < 30; i += 5) {
      // 40-bit big-endian chunk; multiplication, not <<, which wraps at 32 bits
      const n = h.subarray(i, i + 5).reduce((acc, byte) => acc * 256 + byte, 0);
      digits += String(n % 100000).padStart(5, '0');
    }
    return digits;
  };
  const [x, y] = [a, b].sort((p, q) => (p.userId < q.userId ? -1 : 1));
  const all = (await half(x)) + (await half(y));
  return all.match(/.{5}/g)!.join(' ');
}

/** Random franking key (base64); travels inside the encrypted payload. */
export const newFrankingKey = (): string => toB64(rand(32));

/**
 * Message franking: HMAC-SHA256(fk, "<conversationId>|<senderId>|<content>").
 * Stored in clear on the row; useless without fk. A reporter reveals content +
 * fk and the server (report_message) recomputes it, so reports are verifiable.
 */
export async function frankingTag(
  keyB64: string,
  conversationId: string,
  senderId: string,
  content: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    fromB64(keyB64),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    enc.encode(`${conversationId}|${senderId}|${content}`),
  );
  return toB64(new Uint8Array(mac));
}
