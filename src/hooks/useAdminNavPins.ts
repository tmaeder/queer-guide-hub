/**
 * useAdminNavPins — per-browser pinned admin nav items.
 * localStorage-only (mirrors the `admin.cmdk.recent` precedent); no DB, no migration.
 * Shared by the sidebar (Pinned pseudo-section) and the command palette.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { createLocalStorageStore } from '@/lib/localStorageStore';

const STORAGE_KEY = 'admin.nav.pins';

function read(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const store = createLocalStorageStore(STORAGE_KEY, read, [] as string[]);

function togglePin(id: string) {
  const previous = store.getSnapshot();
  store.set(previous.includes(id) ? previous.filter((x) => x !== id) : [...previous, id]);
}

export function useAdminNavPins() {
  const pins = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const isPinned = useCallback((id: string) => pins.includes(id), [pins]);
  return { pins, togglePin, isPinned };
}
