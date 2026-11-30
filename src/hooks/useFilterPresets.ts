import { useSyncExternalStore, useCallback } from 'react';
import { createLocalStorageStore } from '@/lib/localStorageStore';
import type { FilterPreset, AdminTableState } from '@/components/admin/data-table/types';

const MAX_PRESETS = 10;
const stores = new Map<string, ReturnType<typeof createLocalStorageStore<FilterPreset[]>>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPreset(value: unknown): value is FilterPreset {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    typeof value.search === 'string' &&
    isRecord(value.filters) &&
    (value.sorting === null ||
      (isRecord(value.sorting) &&
        typeof value.sorting.column === 'string' &&
        (value.sorting.direction === 'asc' || value.sorting.direction === 'desc'))) &&
    (value.isDefault === undefined || typeof value.isDefault === 'boolean')
  );
}

function readPresets(storageKey: string): FilterPreset[] {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return [];
    const presets: FilterPreset[] = [];
    for (const value of parsed) {
      if (!isPreset(value)) continue;
      presets.push(value);
      if (presets.length === MAX_PRESETS) break;
    }
    return presets;
  } catch {
    return [];
  }
}

function getStore(tableName: string) {
  const key = `admin-table-presets:${tableName}`;
  let store = stores.get(key);
  if (!store) {
    store = createLocalStorageStore(key, () => readPresets(key), [] as FilterPreset[]);
    stores.set(key, store);
  }
  return store;
}

export function useFilterPresets(tableName: string) {
  const store = getStore(tableName);
  const presets = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const save = useCallback(
    (name: string, state: Pick<AdminTableState, 'filters' | 'debouncedSearch' | 'sorting'>) => {
      const preset: FilterPreset = {
        id: crypto.randomUUID(),
        name,
        filters: state.filters,
        search: state.debouncedSearch,
        sorting: state.sorting,
      };
      store.set([preset, ...store.getSnapshot()].slice(0, MAX_PRESETS));
      return preset;
    },
    [store],
  );

  const remove = useCallback(
    (id: string) => {
      const previous = store.getSnapshot();
      const next = previous.filter((p) => p.id !== id);
      if (next.length !== previous.length) store.set(next);
    },
    [store],
  );

  const get = useCallback((id: string) => presets.find((p) => p.id === id) ?? null, [presets]);

  /** Mark one preset as the table's default view (clears the flag on the rest).
   *  Passing the already-default id toggles it off. */
  const setDefault = useCallback(
    (id: string) => {
      const previous = store.getSnapshot();
      if (!previous.some((p) => p.id === id)) return;
      const next = previous.map((p) => ({
        ...p,
        isDefault: p.id === id ? !p.isDefault : false,
      }));
      store.set(next);
    },
    [store],
  );

  const getDefault = useCallback(() => presets.find((p) => p.isDefault) ?? null, [presets]);

  return { presets, save, remove, get, setDefault, getDefault };
}
