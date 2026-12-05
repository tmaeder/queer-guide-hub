import slugs from './cityNetworkSlugs.json';

// Generated alongside geometry: checking availability must not download paths.
const networks = new Set(slugs);
export function hasCityNetwork(slug: string | null | undefined): boolean {
  return Boolean(slug && networks.has(slug));
}
