/**
 * scanSessionStore — keeps an unfinished flyer scan on the device.
 *
 * Mobile browsers discard background tabs freely: switch to the camera app or
 * lock the phone for a while and the page reloads from scratch. Without this,
 * the photos taken, the uploads done and the extracted items were all gone.
 *
 * One record per (user, surface). It holds the staged pages (with the resized
 * image blob until the page is uploaded, so nothing has to be re-taken), the
 * phase the scan was in, and the results once they arrive. It is cleared when
 * the user submits or starts over, and ignored after MAX_AGE_MS.
 *
 * Everything degrades to a no-op where IndexedDB is missing (tests, private
 * modes that disable it): persistence is a recovery aid, never a requirement.
 */

const DB_NAME = 'qg-scan-sessions';
const STORE = 'sessions';
const VERSION = 1;
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PersistedPage {
  id: string;
  fileName: string;
  /** 'pending': the file had not been read yet; `blob` is the original file. */
  mode: 'pending' | 'image' | 'text';
  /** Resized JPEG, kept so a page can be previewed and re-uploaded after a reload. */
  blob?: Blob;
  imageUrl?: string;
  text?: string;
}

export interface PersistedGroup {
  id: string;
  /** Idempotency key for analyze-flyer; stable across retries and reloads. */
  scanId: string;
  pages: PersistedPage[];
}

export interface PersistedSession<R = unknown> {
  key: string;
  userId: string;
  savedAt: number;
  phase: 'staging' | 'scanning' | 'results';
  groups: PersistedGroup[];
  results: R[];
}

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest | void,
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? (req.result as T) : undefined);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function sessionKey(userId: string, surface: string): string {
  return `${userId}:${surface}`;
}

export async function loadScanSession<R>(
  userId: string,
  surface: string,
): Promise<PersistedSession<R> | null> {
  if (!hasIdb()) return null;
  try {
    const row = await withStore<PersistedSession<R>>('readonly', (s) =>
      s.get(sessionKey(userId, surface)),
    );
    if (!row || row.userId !== userId) return null;
    if (Date.now() - row.savedAt > MAX_AGE_MS) {
      void clearScanSession(userId, surface);
      return null;
    }
    return row;
  } catch {
    return null;
  }
}

export async function saveScanSession<R>(
  session: Omit<PersistedSession<R>, 'key' | 'savedAt'>,
  surface: string,
): Promise<void> {
  if (!hasIdb()) return;
  try {
    const row: PersistedSession<R> = {
      ...session,
      key: sessionKey(session.userId, surface),
      savedAt: Date.now(),
    };
    await withStore('readwrite', (s) => s.put(row));
  } catch {
    // Quota or a private mode: the scan still works, it just cannot be recovered.
  }
}

export async function clearScanSession(userId: string, surface: string): Promise<void> {
  if (!hasIdb()) return;
  try {
    await withStore('readwrite', (s) => s.delete(sessionKey(userId, surface)));
  } catch {
    /* nothing to clean */
  }
}
