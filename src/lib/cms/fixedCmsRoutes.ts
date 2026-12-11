/**
 * CMS pages that have their own top-level route (`<CMSRoutePage slug=…>` in
 * src/routes.tsx). Each of these is reachable twice — /privacy and
 * /p/privacy — so /p/:slug redirects to the fixed route, which carries the
 * page's task actions and is the canonical address. Kept in step with
 * routes.tsx by src/lib/cms/__tests__/fixedCmsRoutes.test.ts.
 */
export const FIXED_CMS_ROUTE_SLUGS: readonly string[] = [
  'about-hub',
  'vision',
  'values',
  'press',
  'blog',
  'sustainability',
  'legal',
  'terms',
  'privacy',
  'cookies',
  'dmca',
  'code-licence',
  'data-licence',
  'trademarks',
  'code-of-conduct',
  'security-policy',
  'governance',
  'contributing',
  'accessibility',
];

export function isFixedCmsRouteSlug(slug: string | undefined): slug is string {
  return !!slug && FIXED_CMS_ROUTE_SLUGS.includes(slug.toLowerCase());
}
