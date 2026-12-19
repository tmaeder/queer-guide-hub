/**
 * Splits the generated city network geometry into lazily loaded buckets.
 *
 * `src/components/home/subway/cityNetworkGeometry.ts` holds every city's
 * transit diagram (~230 KB raw, ~58 KB gzip). Before this split it was one
 * chunk, so the homepage's eight cards, a single `/city/:slug` masthead and a
 * search thumbnail all downloaded every city. The build now serves:
 *
 *   virtual:qg-city-network-loader   tiny; maps a bucket number to a dynamic
 *                                    import of that bucket
 *   virtual:qg-city-network/<n>      one chunk per bucket (`city-network-<n>`),
 *                                    the cities `cityNetworkBucket()` puts there
 *
 * Under Vitest (`everythingLoaded`) the loader imports the whole geometry
 * module and hands it over as `preloaded`, so component tests render the
 * diagram on the first pass instead of awaiting a chunk.
 *
 * The data is passed in by vite.config.ts (which imports the generated module
 * directly), so a regenerated geometry file needs a dev-server restart.
 */
import type { Plugin } from 'vite';
import { cityNetworkBucket } from '../../src/components/home/subway/cityNetworkBucket.ts';

export const LOADER_ID = 'virtual:qg-city-network-loader';
const BUCKET_PREFIX = 'virtual:qg-city-network/';
const RESOLVED = '\0';

/** Groups the cities of a geometry record by bucket. Empty buckets are absent. */
export function bucketCityNetworks<T>(networks: Record<string, T>): Map<number, Record<string, T>> {
  const buckets = new Map<number, Record<string, T>>();
  for (const slug of Object.keys(networks).sort()) {
    const n = cityNetworkBucket(slug);
    const bucket = buckets.get(n) ?? {};
    bucket[slug] = networks[slug];
    buckets.set(n, bucket);
  }
  return buckets;
}

/** Loader source: one dynamic import per non-empty bucket. Bucket numbers are
 *  the only values written into the code, so anything but a non-negative
 *  integer is refused rather than escaped. */
export function loaderModule(bucketNumbers: readonly number[]): string {
  for (const n of bucketNumbers) {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`bad city network bucket: ${n}`);
  }
  const entries = [...bucketNumbers]
    .sort((a, b) => a - b)
    .map((n) => `  ${n}: () => import('${BUCKET_PREFIX}${n.toString(10)}'),`)
    .join('\n');
  return [
    'const loaders = {',
    entries,
    '};',
    'export const preloaded = null;',
    'export function loadCityNetworkBucket(n) {',
    '  const load = loaders[n];',
    '  return load ? load().then((m) => m.default) : Promise.resolve({});',
    '}',
    '',
  ].join('\n');
}

/** Rolldown names `\0`-prefixed modules `_virtual_…`; these give each bucket a
 *  readable chunk name, the same reason `en-strings` is named. */
export function cityNetworkChunkGroups(bucketCount: number) {
  return Array.from({ length: bucketCount }, (_, n) => ({
    name: `city-network-${n}`,
    test: new RegExp(`qg-city-network/${n}$`),
    priority: 50,
  }));
}

export function cityNetworkSplit(options: {
  networks: Record<string, unknown>;
  /** Absolute path of cityNetworkGeometry.ts, imported whole under Vitest. */
  geometryPath: string;
  everythingLoaded?: boolean;
}): Plugin {
  const buckets = bucketCityNetworks(options.networks);
  return {
    name: 'qg-city-network-split',
    enforce: 'pre',
    resolveId(id) {
      if (id === LOADER_ID || id.startsWith(BUCKET_PREFIX)) return RESOLVED + id;
      return null;
    },
    load(id) {
      if (id === RESOLVED + LOADER_ID) {
        if (options.everythingLoaded) {
          return [
            `import { CITY_NETWORKS } from ${JSON.stringify(options.geometryPath)};`,
            'export const preloaded = CITY_NETWORKS;',
            'export function loadCityNetworkBucket() { return Promise.resolve({}); }',
            '',
          ].join('\n');
        }
        return loaderModule([...buckets.keys()]);
      }
      if (id.startsWith(RESOLVED + BUCKET_PREFIX)) {
        const n = Number(id.slice((RESOLVED + BUCKET_PREFIX).length));
        const bucket = buckets.get(n);
        if (!bucket) this.error(`city network bucket ${n} is empty`);
        return `export default JSON.parse(${JSON.stringify(JSON.stringify(bucket))});\n`;
      }
      return null;
    },
  };
}
