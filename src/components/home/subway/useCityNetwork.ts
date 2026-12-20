import { useEffect, useState } from 'react';
import { loadCityNetworkBucket, preloaded } from 'virtual:qg-city-network-loader';
import { cityNetworkBucket } from './cityNetworkBucket';
import { hasCityNetwork } from './cityNetworkAvailability';
import type { CityNetwork } from './cityNetworkFrame';

/**
 * One city's network geometry, loaded on demand.
 *
 * Only the bucket holding this slug is downloaded (scripts/vite/
 * city-network-split.ts), and each bucket once per page load. A loaded bucket
 * answers synchronously, so a card that mounts after its bucket arrived draws
 * on its first render.
 */
const loaded = new Map<number, Record<string, CityNetwork>>();
const inflight = new Map<number, Promise<Record<string, CityNetwork>>>();

function loadBucket(n: number): Promise<Record<string, CityNetwork>> {
  let pending = inflight.get(n);
  if (!pending) {
    pending = loadCityNetworkBucket(n).then(
      (bucket) => {
        loaded.set(n, bucket);
        inflight.delete(n);
        return bucket;
      },
      (error: unknown) => {
        // Forget the failure so a later mount asks again; this one draws
        // nothing rather than a wrong city.
        inflight.delete(n);
        throw error;
      },
    );
    inflight.set(n, pending);
  }
  return pending;
}

/** `undefined` = not loaded yet; `null` = this city has no network. */
export function peekCityNetwork(slug: string | null | undefined): CityNetwork | null | undefined {
  if (!slug || !hasCityNetwork(slug)) return null;
  if (preloaded) return preloaded[slug] ?? null;
  const bucket = loaded.get(cityNetworkBucket(slug));
  return bucket ? (bucket[slug] ?? null) : undefined;
}

export interface CityNetworkState {
  network: CityNetwork | null;
  /** True while a network exists for this city but its chunk has not arrived. */
  pending: boolean;
}

export function useCityNetwork(slug: string | null | undefined): CityNetworkState {
  const known = peekCityNetwork(slug);
  // Bumped when this slug's bucket arrives, to re-read the cache.
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (known !== undefined || !slug) return;
    let live = true;
    loadBucket(cityNetworkBucket(slug)).then(
      () => {
        if (live) setVersion((v) => v + 1);
      },
      () => {
        // The diagram is decorative; a failed chunk leaves the slot empty.
      },
    );
    return () => {
      live = false;
    };
  }, [known, slug]);

  return { network: known ?? null, pending: known === undefined };
}
