/**
 * Backup key: one random 256-bit AES key per member, made in the browser.
 * Design and threat model: docs/architecture/backup-key.md.
 *
 * The server stores it only wrapped:
 *   passphrase  PBKDF2-SHA256 (600,000 rounds, 16-byte salt) -> AES-256-GCM
 *   passkey     WebAuthn PRF output -> HKDF-SHA256 -> AES-256-GCM, one per passkey
 * Every wrap and every file binds its context as AES-GCM additional data, so a
 * wrap cannot be replayed onto another member, another passkey or another file.
 *
 * On a device it lives as a NON-EXTRACTABLE CryptoKey in IndexedDB: usable to
 * encrypt and decrypt, never readable as bytes, even by our own code.
 */
import { fromB64, toB64 } from './crypto';

type Bytes = Uint8Array<ArrayBuffer>;

const VERSION = 'qg-backup/v1';
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;

const enc = new TextEncoder();
const rand = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export interface PassphraseWrap {
  kdf: 'pbkdf2-sha256';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
}

export interface KeyWrap {
  iv: string;
  ct: string;
}

const aad = (...parts: string[]) => enc.encode([VERSION, ...parts].join('|'));

/** Same passphrase typed on two keyboards must give the same key. */
const normalise = (p: string) => p.normalize('NFKC');

/** Fresh key material. Only ever held briefly, to make the wraps. */
export const newBackupKeyBytes = (): Bytes => rand(32);

async function passphraseKek(passphrase: string, salt: Bytes, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    enc.encode(normalise(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function prfKek(prfOutput: Bytes, userId: string, credentialId: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: aad(userId, 'prf', credentialId),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(kek: CryptoKey, raw: Bytes, ad: Bytes): Promise<KeyWrap> {
  const iv = rand(12);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad }, kek, raw),
  );
  return { iv: toB64(iv), ct: toB64(ct) };
}

async function open(kek: CryptoKey, wrap: KeyWrap, ad: Bytes): Promise<Bytes> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(wrap.iv), additionalData: ad },
    kek,
    fromB64(wrap.ct),
  );
  return new Uint8Array(pt);
}

export async function wrapWithPassphrase(
  raw: Bytes,
  passphrase: string,
  userId: string,
  iter = PBKDF2_ITERATIONS,
): Promise<PassphraseWrap> {
  const salt = rand(16);
  const kek = await passphraseKek(passphrase, salt, iter);
  const w = await seal(kek, raw, aad(userId, 'passphrase'));
  return { kdf: 'pbkdf2-sha256', iter, salt: toB64(salt), ...w };
}

/** Throws (OperationError) on a wrong passphrase: AES-GCM authenticates. */
export async function unwrapWithPassphrase(
  wrap: PassphraseWrap,
  passphrase: string,
  userId: string,
): Promise<Bytes> {
  const kek = await passphraseKek(passphrase, fromB64(wrap.salt), wrap.iter);
  return open(kek, wrap, aad(userId, 'passphrase'));
}

export async function wrapWithPrf(
  raw: Bytes,
  prfOutput: Bytes,
  userId: string,
  credentialId: string,
): Promise<KeyWrap> {
  const kek = await prfKek(prfOutput, userId, credentialId);
  return seal(kek, raw, aad(userId, 'prf', credentialId));
}

export async function unwrapWithPrf(
  wrap: KeyWrap,
  prfOutput: Bytes,
  userId: string,
  credentialId: string,
): Promise<Bytes> {
  const kek = await prfKek(prfOutput, userId, credentialId);
  return open(kek, wrap, aad(userId, 'prf', credentialId));
}

/** The usable form of the backup key: AES-GCM, not extractable. */
export function importBackupKey(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export interface EncryptedFile {
  /** AES-GCM ciphertext of the file (tag included). */
  bytes: Bytes;
  /** IV the file was encrypted with. */
  iv: string;
  /** base64(iv 12 || AES-GCM(file key 32)), sealed by the backup key. */
  wrappedKey: string;
}

/**
 * Encrypt one document. A fresh file key per document, wrapped by the backup
 * key, so a leaked file key exposes one file and the backup key never touches
 * file bytes directly. `docId` is bound into both layers.
 */
export async function encryptFile(
  backupKey: CryptoKey,
  data: ArrayBuffer,
  docId: string,
): Promise<EncryptedFile> {
  const rawFileKey = rand(32);
  const fileKey = await crypto.subtle.importKey('raw', rawFileKey, 'AES-GCM', false, ['encrypt']);
  const iv = rand(12);
  const bytes = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad('file', docId) },
      fileKey,
      data,
    ),
  );
  const w = await seal(backupKey, rawFileKey, aad('file-key', docId));
  rawFileKey.fill(0);
  const wiv = fromB64(w.iv);
  const wct = fromB64(w.ct);
  const packed = new Uint8Array(wiv.length + wct.length);
  packed.set(wiv);
  packed.set(wct, wiv.length);
  return { bytes, iv: toB64(iv), wrappedKey: toB64(packed) };
}

export async function decryptFile(
  backupKey: CryptoKey,
  bytes: Bytes,
  ivB64: string,
  wrappedKeyB64: string,
  docId: string,
): Promise<ArrayBuffer> {
  const packed = fromB64(wrappedKeyB64);
  const rawFileKey = await open(
    backupKey,
    { iv: toB64(packed.subarray(0, 12)), ct: toB64(packed.subarray(12)) },
    aad('file-key', docId),
  );
  const fileKey = await crypto.subtle.importKey('raw', rawFileKey, 'AES-GCM', false, ['decrypt']);
  rawFileKey.fill(0);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(ivB64), additionalData: aad('file', docId) },
    fileKey,
    bytes,
  );
}

/**
 * A generated passphrase for members who do not want to invent one:
 * 6 groups of 5 from a 32-symbol alphabet = 150 bits.
 */
export function generatePassphrase(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = rand(30);
  let s = '';
  for (let i = 0; i < 30; i++) {
    if (i && i % 5 === 0) s += '-';
    s += alphabet[b[i] % 32];
  }
  return s;
}

// ── local cache ────────────────────────────────────────────────────────────

const DB = 'qg-backup';
const STORE = 'keys';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('backup_storage_unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('backup_storage_unavailable'));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}

export const loadCachedBackupKey = (userId: string) =>
  tx<CryptoKey | undefined>('readonly', (s) => s.get(userId)).catch(() => undefined);
export const cacheBackupKey = (userId: string, key: CryptoKey) =>
  tx('readwrite', (s) => s.put(key, userId)).then(() => undefined);
/** Shared-computer sign-out erases it with the message key. */
export const forgetBackupKey = (userId: string) =>
  tx('readwrite', (s) => s.delete(userId))
    .then(() => undefined)
    .catch(() => undefined);
