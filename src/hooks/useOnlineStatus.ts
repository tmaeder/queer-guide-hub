import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function notify() {
  for (const listener of [...listeners]) listener();
}

function subscribe(onChange: () => void) {
  const listener = () => onChange();
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener('online', notify);
    window.addEventListener('offline', notify);
  }
  return () => {
    if (!listeners.delete(listener) || listeners.size !== 0) return;
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

const getSnapshot = () => (typeof navigator === 'undefined' ? true : navigator.onLine);
const getServerSnapshot = () => true;

/**
 * Tracks the browser's online/offline state. Mirrors `navigator.onLine`
 * and listens for `online` / `offline` events. Used by Today-mode to show
 * a banner when we're serving cached data.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
