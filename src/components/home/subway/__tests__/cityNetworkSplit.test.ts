import { describe, expect, it } from 'vitest';
import {
  bucketCityNetworks,
  cityNetworkChunkGroups,
  loaderModule,
} from '../../../../../scripts/vite/city-network-split';
import { CITY_NETWORKS } from '../cityNetworkGeometry';
import { CITY_NETWORK_BUCKETS, cityNetworkBucket } from '../cityNetworkBucket';

/**
 * The build splits the transit geometry into buckets so a page drawing one
 * city downloads a few KB (scripts/vite/city-network-split.ts). These pin the
 * split's arithmetic: every city in exactly one bucket, the one the runtime
 * will ask for, and no bucket large enough to be the old whole file again.
 */
describe('city network split', () => {
  const buckets = bucketCityNetworks(CITY_NETWORKS);
  const slugs = Object.keys(CITY_NETWORKS);

  it('puts every city in exactly one bucket, the one the runtime asks for', () => {
    // Positive control: an empty geometry would satisfy everything below.
    expect(slugs.length).toBeGreaterThan(100);
    const seen = new Map<string, number>();
    for (const [n, bucket] of buckets) {
      for (const slug of Object.keys(bucket)) {
        expect(seen.has(slug), `${slug} in two buckets`).toBe(false);
        seen.set(slug, n);
        expect(bucket[slug]).toBe(CITY_NETWORKS[slug]);
      }
    }
    expect(seen.size).toBe(slugs.length);
    for (const slug of slugs) expect(seen.get(slug)).toBe(cityNetworkBucket(slug));
  });

  it('keeps buckets small and in range', () => {
    for (const n of buckets.keys()) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(CITY_NETWORK_BUCKETS);
    }
    const largest = Math.max(...[...buckets.values()].map((b) => Object.keys(b).length));
    // scripts/check-bundle-shape.mjs fails a chunk holding more than 30.
    expect(largest).toBeLessThanOrEqual(30);
  });

  it('is deterministic', () => {
    expect(cityNetworkBucket('berlin')).toBe(cityNetworkBucket('berlin'));
    expect(cityNetworkBucket('')).toBe(0x811c9dc5 % CITY_NETWORK_BUCKETS);
  });

  it('the loader imports each non-empty bucket and nothing else', () => {
    const source = loaderModule([...buckets.keys()]);
    const imported = [...source.matchAll(/import\('virtual:qg-city-network\/(\d+)'\)/g)].map((m) =>
      Number(m[1]),
    );
    expect(imported.sort((a, b) => a - b)).toEqual([...buckets.keys()].sort((a, b) => a - b));
    expect(source).not.toMatch(/cityNetworkGeometry/);
  });

  it('refuses a bucket number that is not a non-negative integer', () => {
    expect(() => loaderModule([1, 2.5])).toThrow(/bad city network bucket/);
    expect(() => loaderModule([-1])).toThrow(/bad city network bucket/);
  });

  it('names one chunk per bucket', () => {
    const groups = cityNetworkChunkGroups(CITY_NETWORK_BUCKETS);
    expect(groups).toHaveLength(CITY_NETWORK_BUCKETS);
    expect(groups[3].test.test('\0virtual:qg-city-network/3')).toBe(true);
    // Anchored: bucket 3 must not also claim 30-39.
    expect(groups[3].test.test('\0virtual:qg-city-network/31')).toBe(false);
  });
});
