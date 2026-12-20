import { useEffect, useSyncExternalStore } from 'react';
import core from 'virtual:qg-icons-core';
import type { TransitIconName } from './transitIconPaths';

/**
 * Drawing data for the icon renderer, loaded in two parts
 * (scripts/vite/icon-split.ts): the startup icons are here from the start,
 * the rest arrive in one deferred chunk. Lazy routes wait for that chunk
 * (src/utils/lazyRetry.ts); an icon rendered before it arrives draws nothing
 * and fills in when it does, without a layout shift (its box is sized by the
 * caller).
 */
export type IconEntry =
  | [path: string, hex: string]
  | [path: string, hex: string, fills: [d: string, fill: string, outline?: number][]];

const table: Partial<Record<TransitIconName, IconEntry>> = { ...core };
const listeners = new Set<() => void>();
let pending: Promise<void> | null = null;

function importRest() {
  return import('virtual:qg-icons-rest').then((module) => module.default);
}

/** Starts (once) and returns the download of the deferred icons. */
export function loadAllIcons(): Promise<void> {
  if (!pending) {
    pending = importRest()
      .catch(() => new Promise<void>((resolve) => setTimeout(resolve, 500)).then(importRest))
      .then((rest) => {
        Object.assign(table, rest);
        listeners.forEach((notify) => notify());
      });
    // A failed download is not cached; the next icon that needs it retries.
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
}

/** Resolves when every icon is drawable, or after `timeoutMs`, whichever is first. */
export function waitForIcons(timeoutMs = 3000): Promise<void> {
  return Promise.race([
    loadAllIcons().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export function iconEntry(name: TransitIconName): IconEntry | undefined {
  return table[name];
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** The drawing for `name`; `undefined` until its chunk has arrived. */
export function useIconEntry(name: TransitIconName): IconEntry | undefined {
  const entry = useSyncExternalStore(
    subscribe,
    () => table[name],
    () => table[name],
  );
  useEffect(() => {
    if (!entry) void loadAllIcons().catch(() => undefined);
  }, [entry]);
  return entry;
}
