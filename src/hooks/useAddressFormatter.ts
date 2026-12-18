import { useEffect, useState } from 'react';

type AddressFormatModule = typeof import('@/lib/addressFormat');

let loaded: AddressFormatModule | null = null;
let loading: Promise<AddressFormatModule> | null = null;

function loadAddressFormat(): Promise<AddressFormatModule> {
  loading ??= import('@/lib/addressFormat').then((mod) => {
    loaded = mod;
    return mod;
  });
  return loading;
}

/**
 * The country address templates, loaded only when `needed`.
 *
 * Returns null until the module has arrived (or when not needed); callers show
 * the free text from src/lib/addressParts.ts meanwhile. Loading on demand
 * keeps ~50 KB gzip of templates out of the shared detail-page chunk, where a
 * static import put it on every entity page although no row had structured
 * parts yet.
 */
export function useAddressFormatter(needed: boolean): AddressFormatModule | null {
  const [mod, setMod] = useState<AddressFormatModule | null>(loaded);

  useEffect(() => {
    if (!needed || mod) return;
    let alive = true;
    loadAddressFormat()
      .then((m) => {
        if (alive) setMod(m);
      })
      .catch(() => {
        // A failed chunk load leaves the free text on screen, which is correct.
      });
    return () => {
      alive = false;
    };
  }, [needed, mod]);

  return needed ? mod : null;
}
