import { mergedVillageCitySlug } from '../../src/lib/mergedVillageRedirects.ts';

/**
 * Edge 301s for legacy URL shapes that `public/_redirects` declares but that
 * production does not honour.
 *
 * Measured on prod 2026-12-13: `/places/seattle`, `/cities/seattle`,
 * `/countries/germany` and `/rights/trans-rights` all reached this middleware
 * and returned its hard 404, although each matches a 301 rule well inside the
 * first 100 entries of `public/_redirects` (rules 27, 65-67). Google Search
 * Console listed such URLs among the site's 303 "Not found (404)" pages, so
 * the link equity of every old inbound link to them was being discarded. The
 * `/:lang/`-prefixed forms (`/de/villages/sitges`) never had an edge rule at
 * all: `src/lib/mergedVillageRedirects.ts` covers them only client-side, and a
 * crawler runs no JavaScript.
 *
 * Same pattern as `placeTagRedirect.ts`: the middleware resolves the redirect
 * itself so the cold request gets its 301 whatever the `_redirects` parser
 * did. Only single-segment shapes are handled, and every target is a real
 * detail route, which then 404s on its own if the slug does not exist.
 */
const SLUG = '([a-z0-9][a-z0-9-]*)';

type Rule = { pattern: RegExp; target: (slug: string) => string | null };

const RULES: Rule[] = [
  // Old /places/:slug links pointed at city slugs (`_redirects` rule
  // `/places/*  /city/:splat`). Bare /places is the editorial Atlas and is
  // handled by appRedirect before this runs.
  { pattern: new RegExp(`^/places/${SLUG}$`), target: (s) => `/city/${s}` },
  // Plural detail URLs leak in from external links. `/cities/compare` is a
  // real SPA route and must never be rewritten.
  {
    pattern: new RegExp(`^/cities/${SLUG}$`),
    target: (s) => (s === 'compare' ? null : `/city/${s}`),
  },
  { pattern: new RegExp(`^/countries/${SLUG}$`), target: (s) => `/country/${s}` },
  // /rights folded into the Knowledge hub (2026-11-01). The SPA's own
  // /rights/sources and /rights/trans are exact appRedirect entries and are
  // resolved before this runs.
  {
    pattern: new RegExp(`^/rights/${SLUG}$`),
    target: (s) => `/tags/rights-by-country/${s}`,
  },
  // Villages hard-merged into their city (migration 20260928100000).
  {
    pattern: new RegExp(`^/villages/${SLUG}$`),
    target: (s) => {
      const city = mergedVillageCitySlug(s);
      return city ? `/city/${city}` : null;
    },
  },
];

export function legacyPathEdgeLocation(
  basePath: string,
  locale: string,
  defaultLocale: string,
  search = '',
): string | null {
  const path = basePath.replace(/\/+$/, '').toLowerCase();
  for (const rule of RULES) {
    const match = path.match(rule.pattern);
    if (!match) continue;
    const target = rule.target(match[1]);
    if (!target) return null;
    const localePrefix = locale === defaultLocale ? '' : `/${locale}`;
    return `${localePrefix}${target}${search}`;
  }
  return null;
}
