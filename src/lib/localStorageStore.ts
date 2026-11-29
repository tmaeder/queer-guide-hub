/**
 * Shared browser-local snapshots for useSyncExternalStore. The supplied reader
 * validates storage and returns a fallback when reading fails. Storage writes
 * happen in actions, outside React state updaters and their StrictMode replay.
 */
export function createLocalStorageStore<T>(
  key: string,
  read: () => T,
  empty: T,
  changeEvent?: string,
) {
  let snapshot = empty;
  let initialized = false;
  const listeners = new Set<() => void>();

  function getSnapshot(): T {
    if (typeof window === 'undefined') return empty;
    if (!initialized) {
      snapshot = read();
      initialized = true;
    }
    return snapshot;
  }

  function notify() {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener();
    }
  }

  function refresh() {
    const next = read();
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
    snapshot = next;
    notify();
  }

  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh();
  }

  return {
    getSnapshot,
    getServerSnapshot: () => empty,
    subscribe(onChange: () => void) {
      const listener = () => onChange();
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener('storage', onStorage);
        if (changeEvent) window.addEventListener(changeEvent, refresh);
        // Close the gap between rendering and installing the listener.
        refresh();
      }
      return () => {
        if (!listeners.delete(listener)) return;
        if (listeners.size === 0) {
          window.removeEventListener('storage', onStorage);
          if (changeEvent) window.removeEventListener(changeEvent, refresh);
          initialized = false;
        }
      };
    },
    set(next: T) {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Mounted consumers still share the session's change if storage fails.
      }
      snapshot = next;
      initialized = true;
      notify();
    },
  };
}
