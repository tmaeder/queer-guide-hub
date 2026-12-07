/**
 * Device key storage. The private CryptoKey is non-extractable and stored by
 * structured clone in IndexedDB, so its bytes are never readable by JS — not
 * even ours. Pins (public keys we have seen per contact) are public data and
 * live in localStorage.
 */

export interface StoredDevice {
  id: string;
  publicKey: string;
  privateKey: CryptoKey;
  /** ECDSA signing key (non-extractable); missing on devices made before signatures. */
  signingKey?: CryptoKey;
  signingPublic?: string;
}

const DB = 'qg-e2ee';
const STORE = 'devices';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('e2ee_storage_unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('e2ee_storage_unavailable'));
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const loadDevice = (userId: string) =>
  tx<StoredDevice | undefined>('readonly', (s) => s.get(userId));
export const saveDevice = (userId: string, d: StoredDevice) =>
  tx('readwrite', (s) => s.put(d, userId)).then(() => undefined);
export const deleteDevice = (userId: string) =>
  tx('readwrite', (s) => s.delete(userId)).then(() => undefined);

/** Per contact: device keys first seen (TOFU), whether the user verified the safety number. */
export interface Pin {
  keys: string[];
  verified: boolean;
  /** Set when the contact's keys changed since we pinned them; cleared on acknowledge. */
  changed: boolean;
  /** Per device public key: the signing key first seen for it (TOFU). */
  signing?: Record<string, string>;
}

const pinKey = (me: string) => `qg-e2ee-pins:${me}`;

export function loadPins(me: string): Record<string, Pin> {
  try {
    return JSON.parse(localStorage.getItem(pinKey(me)) ?? '{}');
  } catch {
    return {};
  }
}

export function savePins(me: string, pins: Record<string, Pin>) {
  try {
    localStorage.setItem(pinKey(me), JSON.stringify(pins));
  } catch {
    // storage full / blocked: pins degrade to per-session, never block messaging
  }
}
