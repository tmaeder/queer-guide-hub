/**
 * /sitemap-spots.xml — places and organisations under /spots/:slug. Exists only while the
 * spots URL switch is on (functions/_lib/spots.ts); off, it 404s and sitemap-venues.xml stays
 * in the index, so nothing advertises a URL that is not canonical.
 *
 * Same row rules as the pages: venues as sitemap-venues.xml; organisations as
 * organizationDetail's `indexable` (not a venue's identity, ≥150 chars of real text).
 */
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
import { spotsCanonical } from './_lib/spots';

const ORG_MIN_TEXT = 150;

const plainLength = (html: unknown) =>
  typeof html === 'string'
    ? html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim().length
    : 0;

export const onRequest: PagesFunction<Env> = withEdgeCache(async ({ env, request }) => {
  if (!spotsCanonical(env)) return new Response('Not found', { status: 404 });
  const part = partFilter(request);
  if (part === null) return new Response('Not found', { status: 404 });

  const [venues, orgs] = await Promise.all([
    fetchRows(env, 'venues', 'slug,updated_at', publicVenueDiscoveryFilter() + part),
    fetchRows(
      env,
      'organizations',
      'slug,updated_at,description,editorial_long',
      'slug=not.is.null&status=eq.active&safety_gated=eq.false&duplicate_of_id=is.null' +
        '&primary_venue_id=is.null' +
        part,
    ),
  ]);
  const indexableOrgs = orgs.filter(
    (o) => plainLength(o.editorial_long ?? o.description) >= ORG_MIN_TEXT,
  );

  const entries: SitemapEntry[] = [...venues, ...indexableOrgs]
    .filter((r) => typeof r.slug === 'string' && (r.slug as string).length > 0)
    .map((r) => ({
      loc: `${ORIGIN}/spots/${encodeURIComponent(r.slug as string)}`,
      lastmod: typeof r.updated_at === 'string' ? (r.updated_at as string).slice(0, 10) : undefined,
      changefreq: 'weekly',
      priority: 0.6,
    }));
  return xmlResponse(urlsetXml(entries), 3600);
}, 'public-venue-discovery-v1');
