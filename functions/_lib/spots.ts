/**
 * The spots URL switch (spots P4). ONE flag, off by default: the Cloudflare Pages
 * environment variable SPOTS_CANONICAL. Unset or anything but '1' = today's behaviour,
 * byte for byte: /venues/:slug and /organizations/:slug stay canonical, /spots/:slug
 * declares them canonical, sitemap-spots.xml 404s.
 *
 * Set to '1' it moves ~103k indexed URLs: /spots/:slug becomes canonical, the old detail
 * URLs 301 to it, sitemap-spots.xml replaces sitemap-venues.xml in the index, and the SPA
 * (told through a <meta name="qg-spots-canonical"> tag the middleware injects) links and
 * canonicalises to /spots. Do not flip it without the owner's explicit go-ahead.
 */
import type { Env } from './sitemap';

export function spotsCanonical(env: Pick<Env, 'SPOTS_CANONICAL'>): boolean {
  return env.SPOTS_CANONICAL === '1';
}

const OLD_DETAIL = /^\/(venues|organizations)\/([^/]+)$/;
// Single-segment children of /venues that are routes, not venue slugs.
const NOT_SLUGS = new Set(['guides', 'leaderboard', 'passport']);

/** 301 target for an old detail URL when the switch is on, else null. */
export function spotsRedirect(
  env: Pick<Env, 'SPOTS_CANONICAL'>,
  cleanPath: string,
  locale: string,
  search: string,
): string | null {
  if (!spotsCanonical(env)) return null;
  const m = OLD_DETAIL.exec(cleanPath);
  if (!m || NOT_SLUGS.has(m[2])) return null;
  return `${locale && locale !== 'en' ? `/${locale}` : ''}/spots/${m[2]}${search}`;
}
