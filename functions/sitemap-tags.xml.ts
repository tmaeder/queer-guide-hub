import { includeKnowledgeSitemapEntry } from '../src/lib/knowledge/indexPolicy';
import {
  withEdgeCache,
  fetchRows,
  urlsetXml,
  xmlResponse,
  ORIGIN,
  type Env,
  type SitemapEntry,
} from './_lib/sitemap';

export const onRequest: PagesFunction<Env> = withEdgeCache(async ({ env }) => {
  const rows = await fetchRows(
    env,
    'unified_tags',
    'slug,updated_at,status',
    // seo_indexable was never gated here — 100 active-but-noindex tags were
    // being advertised to crawlers (measured 2026-08-02).
    'slug=not.is.null&status=eq.active&seo_indexable=eq.true',
  );
  const entries: SitemapEntry[] = rows
    .filter(
      (r) =>
        typeof r.slug === 'string' && r.slug.length > 0 && includeKnowledgeSitemapEntry(r.slug),
    )
    .map((r) => ({
      loc: `${ORIGIN}/tags/${encodeURIComponent(r.slug as string)}`,
      lastmod: typeof r.updated_at === 'string' ? (r.updated_at as string).slice(0, 10) : undefined,
      changefreq: 'monthly',
      priority: 0.4,
    }));
  return xmlResponse(urlsetXml(entries), 3600);
});
