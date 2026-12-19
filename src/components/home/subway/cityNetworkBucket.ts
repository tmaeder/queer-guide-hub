/**
 * Which lazily loaded chunk holds a city's network geometry.
 *
 * The geometry for every city (`cityNetworkGeometry.ts`, ~230 KB) used to ship
 * as one chunk, so a page drawing ONE city's network downloaded all of them.
 * The build now splits it into `CITY_NETWORK_BUCKETS` chunks
 * (scripts/vite/city-network-split.ts) and this function, shared by the build
 * plugin and the runtime loader, says which one a slug lives in.
 *
 * Why buckets rather than one chunk per city: the loader carries one entry per
 * chunk, and ~300 per-city entries would weigh about as much as the data a
 * homepage needs. At 64 a bucket is a few KB and holds about five cities.
 *
 * FNV-1a over UTF-16 code units: deterministic, no dependencies, and the same
 * in Node (the build) and the browser. Changing the count or the hash only
 * reshuffles chunks; nothing stores a bucket number.
 */
export const CITY_NETWORK_BUCKETS = 64;

export function cityNetworkBucket(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % CITY_NETWORK_BUCKETS;
}
