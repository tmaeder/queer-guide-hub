/**
 * The one place that puts the brand on a page title. Used by the app (useMeta)
 * and the edge (functions/_lib), so both print the same title for a URL.
 */
export const SITE_NAME = 'Queer Guide';
export const TITLE_SUFFIX = ` | ${SITE_NAME}`;

// A trailing brand after any separator pages have used. The separator needs a
// space on both sides, so "About Queer Guide" keeps its name.
const TRAILING_BRAND = /(?:\s+[|–—-]\s+Queer Guide)+\s*$/;

/** "X", "X | Queer Guide" and "X — Queer Guide" all become "X | Queer Guide". */
export function withSiteName(title: string | null | undefined): string {
  const bare = (title ?? '').replace(TRAILING_BRAND, '').trim();
  return !bare || bare === SITE_NAME ? SITE_NAME : `${bare}${TITLE_SUFFIX}`;
}

/** Same, with the page's own part shortened so the brand still fits in `max`. */
export function withSiteNameMax(title: string, max: number): string {
  const full = withSiteName(title);
  if (full.length <= max || full === SITE_NAME) return full;
  const room = max - TITLE_SUFFIX.length - 1;
  const own = full.slice(0, -TITLE_SUFFIX.length);
  return `${own.slice(0, room).trimEnd()}…${TITLE_SUFFIX}`;
}
