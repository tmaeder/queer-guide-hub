/**
 * Paths whose last segment is a bearer secret (a one-time token), and the
 * query params that can carry such a path ("sign in, then come back to it").
 * Anything that records URLs outside the browser (Sentry here, Umami in
 * public/umami.js) must pass them through this first.
 *
 * public/umami.js is plain public JS and cannot import this file; its
 * SECRET_PATH and DROP_PARAMS are copies and must stay in step with these.
 */
const SECRET_PATH = /(\/(?:claim|meet\/groups\/invite)\/)[^/?#]+/;
const RETURN_PARAMS = ['redirect', 'next'];

/** Accepts a full URL or a path; returns the same shape with secrets removed. */
export function scrubSecretPaths(url: string): string {
  if (!url) return url;
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
  let parsed: URL;
  try {
    parsed = new URL(url, 'https://scrub.invalid');
  } catch {
    return url.replace(SECRET_PATH, '$1:token');
  }
  const hadParam = RETURN_PARAMS.some((key) => parsed.searchParams.has(key));
  if (!hadParam && !SECRET_PATH.test(parsed.pathname)) return url;
  for (const key of RETURN_PARAMS) parsed.searchParams.delete(key);
  const path = parsed.pathname.replace(SECRET_PATH, '$1:token');
  return (absolute ? parsed.origin : '') + path + parsed.search + parsed.hash;
}
