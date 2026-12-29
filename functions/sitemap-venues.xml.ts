import {
  withEdgeCache,
  partFilter,
  fetchRows,
  urlsetXml,
  xmlResponse,
  ORIGIN,
  type Env,
  type SitemapEntry,
} from './_lib/sitemap';
import { publicVenueDiscoveryFilter } from './_lib/venueDiscovery';

export const onRequest: PagesFunction<Env> = withEdgeCache(async ({ env, request }) => {
  const part = partFilter(request);
  if (part === null) return new Response('Not found', { status: 404 });
  // P1.1 — only include rows whose seo_indexable flag is true. The DB default
  // is true, but admin/editorial workflows can flip it to remove placeholder
  // or low-quality rows from search without deleting them.
  // Safety layer — exclude high-risk-country (safety_gated) venues so their
  // URLs are never published to crawlers. fetchRows uses the service-role key
  // (RLS bypassed), so this filter must be explicit.
  const rows = await fetchRows(
    env,
    'venues',
    'slug,updated_at',
    // duplicate_of_id — merged venues are redirect stubs, not pages. Before
    // pagination landed the 1000-row truncation hid them; unpaginated this
    // filter is worth 10,538 duplicate URLs (measured 2026-08-02).
    publicVenueDiscoveryFilter() + part,
  );
  const entries: SitemapEntry[] = rows
    .filter((r) => typeof r.slug === 'string' && (r.slug as string).length > 0)
    .map((r) => ({
      loc: `${ORIGIN}/venues/${encodeURIComponent(r.slug as string)}`,
      lastmod: typeof r.updated_at === 'string' ? (r.updated_at as string).slice(0, 10) : undefined,
      changefreq: 'weekly',
      priority: 0.6,
    }));
  return xmlResponse(urlsetXml(entries), 3600);
}, 'public-venue-discovery-v1');
