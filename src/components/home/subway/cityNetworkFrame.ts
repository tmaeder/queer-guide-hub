/**
 * The pieces of `cityNetworkGeometry.ts` a renderer needs without the data.
 *
 * App code must not import the generated module: its data now loads per bucket
 * (scripts/vite/city-network-split.ts, useCityNetwork.ts). Today the bundler
 * would drop the unused data if only the frame were imported, but one reader of
 * CITY_NETWORKS brings all ~230KB back, so app code imports from here and
 * scripts/check-bundle-shape.mjs fails the build on a chunk holding many
 * cities. Types are erased, so re-exporting them is free; the frame is
 * duplicated and pinned equal by `__tests__/cityNetworkGeometry.test.ts`.
 */
export type { CityNetwork, NetworkLine, NetworkMode } from './cityNetworkGeometry';

export const NETWORK_VIEWBOX = { w: 200, h: 110 } as const;
