/**
 * /sitemap-static.xml — hand-curated static routes. Excludes auth/user-only.
 */
import { withEdgeCache, urlsetXml, xmlResponse, ORIGIN, type Env } from './_lib/sitemap';
import { STATIC_ROUTE_META, isIndexable } from './_lib/routeMeta';
import { fetchHelpHotlines, helpSitemapEntries } from './_lib/helpCountry';

const today = () => new Date().toISOString().slice(0, 10);

// Route additions must bypass an older deployment's hour-long cached URL list.
export const onRequest: PagesFunction<Env> = withEdgeCache(async ({ env }) => {
  const lastmod = today();
  const entries = Object.keys(STATIC_ROUTE_META)
    .filter(isIndexable)
    .map((path) => ({
      loc: `${ORIGIN}${path === '/' ? '' : path}`,
      lastmod,
      changefreq: path === '/' ? ('daily' as const) : ('weekly' as const),
      priority: path === '/' ? 1.0 : 0.7,
    }));
  // Per-country crisis-line pages (/help/de, …): one per country with lines.
  const help = helpSitemapEntries(await fetchHelpHotlines(env).catch(() => []), lastmod);
  return xmlResponse(urlsetXml([...entries, ...help]), 3600);
}, Object.keys(STATIC_ROUTE_META).sort().join('|'));
