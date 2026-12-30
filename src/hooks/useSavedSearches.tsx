import { useSyncExternalStore } from 'react';
import { createLocalStorageStore } from '@/lib/localStorageStore';

const STORAGE_KEY = 'qg.marketplace.savedSearches';
const MAX_SEARCHES = 20;

export interface SavedSearch {
  id: string;
  name: string;
  query: string; // URL search string e.g. "?tab=products&sort=price_asc"
  createdAt: number;
}

function load(): SavedSearch[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (s): s is SavedSearch =>
          s !== null &&
          typeof s === 'object' &&
          typeof s.id === 'string' &&
          !!s.id &&
          typeof s.name === 'string' &&
          !!s.name &&
          typeof s.query === 'string' &&
          !!s.query,
      )
      .slice(0, MAX_SEARCHES);
  } catch {
    return [];
  }
}

const store = createLocalStorageStore(STORAGE_KEY, load, [] as SavedSearch[]);

function save(name: string, query: string): SavedSearch {
  const now = Date.now();
  const next = {
    id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Untitled',
    query,
    createdAt: now,
  };
  store.set([next, ...store.getSnapshot()].slice(0, MAX_SEARCHES));
  return next;
}

function remove(id: string) {
  const previous = store.getSnapshot();
  const next = previous.filter((s) => s.id !== id);
  if (next.length !== previous.length) store.set(next);
}

/** One shared snapshot for the header menu and marketplace button. */
export function useSavedSearches() {
  const searches = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  return { searches, save, remove };
}
