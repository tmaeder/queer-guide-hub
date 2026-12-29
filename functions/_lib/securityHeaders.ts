/**
 * Centralised security headers + CSP for HTML responses.
 *
 * Static, non-HTML responses (hashed assets, /build-id.txt, JSON
 * sitemaps, …) inherit the policy from `public/_headers`. The
 * middleware uses this module for:
 *   - the rewritten SPA shell (HTML)
 *   - the synthetic 404 for unknown detail slugs
 *   - the synthetic 404 for missing static-asset paths (F2)
 *
 * The CSP is generated per-request with a fresh nonce that is also
 * applied to every <script> and <style> tag in the HTML by the middleware's
 * HTMLRewriter. This removes the long-standing `'unsafe-inline'` on
 * `script-src` from the CSP — the only inline scripts now run with the
 * nonce, every other script is hashed-URL same-origin.
 *
 * Notes:
 *  - Stylesheet blocks require a nonce. `style-src-attr` retains the
 *    inline-attribute exception needed by rich content and widgets. This
 *    does not authorize an injected <style> block.
 *  - The connect/script/frame allow-lists have been trimmed: every
 *    host that no front-end code actually loads (Microsoft Clarity,
 *    Google Analytics / Tag Manager, ipapi.co) has been removed so the
 *    browser blocks them if a third-party widget ever tries to inject
 *    one.
 */

const CONNECT_SRC = [
  "'self'",
  'https://*.supabase.co',
  'https://*.maeder-tobiassimon.workers.dev',
  'https://*.queer.guide',
  'https://protomaps.github.io',
  'https://challenges.cloudflare.com',
  'https://js.stripe.com',
  'https://maps.googleapis.com',
  'https://maps.gstatic.com',
  'https://commons.wikimedia.org',
  'https://en.wikipedia.org',
  'https://widget.getyourguide.com',
  'https://*.getyourguide.com',
  'https://api.travelpayouts.com',
  'https://pics.avs.io',
  'https://*.hotellook.com',
  'https://*.ingest.sentry.io',
  'https://*.ingest.de.sentry.io',
  'https://*.ingest.us.sentry.io',
  'https://api.open-meteo.com',
  'https://archive-api.open-meteo.com',
  'wss://*.supabase.co',
  // Cloudflare RealtimeKit video calls (src/components/calls): signaling,
  // UI Kit assets and chat file storage.
  'https://*.realtime.cloudflare.com',
  'wss://*.realtime.cloudflare.com',
  'https://*.r2.cloudflarestorage.com',
];

const SCRIPT_SRC_HOSTS = [
  "'self'",
  'https://challenges.cloudflare.com',
  'https://js.stripe.com',
  'https://maps.googleapis.com',
  'https://maps.gstatic.com',
  'https://widget.getyourguide.com',
];

// Intentionally empty. Two inline-script SHA-256 hashes were previously
// allow-listed here under the assumption they were Cloudflare Pages' own
// beacon. They are in fact the inline stubs that bootstrap Google Tag Manager
// + Microsoft Clarity — allow-listing them re-enables the analytics chain this
// project intentionally turned off. They stay blocked. (CF's Web Analytics
// beacon is an external script under script-src hosts, not an inline hash.)
//
// Root cause traced 2026-06-10: the stubs (GTM-5KHP3NFH, "first-party mode"
// Google tag) were injected at the Cloudflare ZONE layer by the
// "Google tag gateway" setting (API: zones/{id}/settings/google_tag_gateway),
// AFTER this middleware runs — browser UAs only, so curl never saw them. They
// reached the page at document lines 2-3, the nonce CSP blocked them, and that
// was the two console errors on every page.
//
// RESOLVED — and the paragraph above used to end "the permanent fix is turning
// OFF Google tag gateway in the CF dashboard", which is now a stale instruction
// pointing at a setting that is already off. Re-measured 2026-09-13 in a REAL
// browser against live prod, on fresh uncached documents (`cf-cache-status:
// DYNAMIC`, no `age`) for `/` and `/venues`: no `googletagmanager`, no
// `clarity.ms`, `window.gtag`/`dataLayer`/`clarity` all undefined, and no CSP
// violation in the console. The gateway is off.
//
// HOW TO RE-CHECK, because curl cannot answer this: the injection is
// browser-UA gated, so `curl -H 'User-Agent: Mozilla/…'` returning zero hits
// proves nothing — only a real browser does. Load the page and evaluate
// `/googletagmanager|GTM-[A-Z0-9]{6,}/.test(document.documentElement.outerHTML)`.
// Note that a CSP-BLOCKED script is still present in the DOM, so absence from
// the DOM means not injected, not merely not executed.
//
// The list stays empty regardless of the gateway's state: these hashes are
// third-party analytics this project does not run, and allow-listing them
// would re-enable that chain the moment the setting is flipped back on.
// Do NOT add the hashes here.
const CF_PAGES_INLINE_SCRIPT_HASHES: string[] = [];

const FRAME_SRC = [
  'https://www.youtube-nocookie.com',
  'https://embed.music.apple.com',
  'https://w.soundcloud.com',
  'https://open.spotify.com',
  "'self'",
  'https://challenges.cloudflare.com',
  'https://js.stripe.com',
  'https://widget.getyourguide.com',
  'https://*.getyourguide.com',
];

// Every content image is served from R2 via img.queer.guide; external URLs are
// rewritten to the image-cdn pull-through by src/lib/r2ImageGuard.ts before
// they load. This directive is the backstop: a URL the guard misses is refused
// rather than hotlinked. Private images use signed Cloudflare delivery from a
// separate private R2 bucket. Keep in sync with public/_headers.
const IMG_SRC = ["'self'", 'data:', 'blob:', 'https://img.queer.guide'];
// Podcast audio. Episodes are hosted on the SHOW's own CDN, never ours: 47
// distinct hosts across the live corpus (media.blubrry.com, anchor.fm,
// sphinx.acast.com, mcdn.podbean.com, traffic.libsyn.com, …) and a new show
// brings a new one whenever it launches.
//
// WITHOUT THIS DIRECTIVE media-src falls back to `default-src 'self'` and the
// browser refuses EVERY episode. Measured on prod before the fix:
// `MEDIA_ELEMENT_ERROR: Media load rejected by URL safety check`, the element
// stuck at readyState 0 / networkState 3 (NO_SOURCE), while the player UI
// rendered and wired the src correctly. curl fetching the same URL proves the
// SERVER serves it and says NOTHING about whether a BROWSER may load it —
// which is why this survived a full round of prod verification.
//
// A host allowlist was considered and rejected: CSP re-checks media at EVERY
// hop of a redirect, and podcast prefixes chain across domains for analytics —
// one measured episode went podtrac.com → pdst.fm → mgln.ai → pscrb.fm →
// traffic.megaphone.fm, five hosts for one file. A list that misses any
// intermediate kills the episode silently, and prefixes change without notice.
// So `https:` (unlike IMG_SRC above, which is R2-only).
// Plain http: is deliberately NOT allowed — `upgrade-insecure-requests` below
// rewrites the 1,286 http:// episode URLs in the corpus.
const MEDIA_SRC = ["'self'", 'blob:', 'https:'];
// *.supabase.co allows custom brand fonts served from our storage bucket
// (Design & Branding control center). Keep in sync with public/_headers font-src.
const FONT_SRC = ["'self'", 'data:', 'https://protomaps.github.io', 'https://*.supabase.co'];

// CSP violation reports go to a same-origin forwarder (functions/api/csp-report.ts)
// that relays them to Sentry's security endpoint using the DSN from the Pages
// env. Same-origin because public/_headers is a static file and cannot derive
// a URL from a runtime secret. Keep in sync with public/_headers.
export const CSP_REPORT_PATH = '/api/csp-report';
export const CSP_REPORT_GROUP = 'csp-endpoint';

// Sonner 2.0.8 inserts one fixed stylesheet at module evaluation, before React
// renders. Authorize only those exact bytes; the regression test recomputes
// this hash from the installed package so upgrades cannot silently break it.
export const SONNER_STYLE_HASH = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

// Sonner appends its <style> to <head> while still EMPTY and fills it in the
// next statement, so the browser checks the empty element first and logs a
// violation (and sends a CSP report) on every page view. The empty-string hash
// authorizes zero CSS; the filled sheet is still held to SONNER_STYLE_HASH.
export const EMPTY_STYLE_HASH = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";

// force-graph (city district network) and its float-tooltip dependency each
// inject one fixed un-nonced <style> at module evaluation, via the same
// empty-then-fill pattern as Sonner. Blocked, the graph canvas loses
// display:block/user-select:none and the tooltip loses its positioning.
// Regression test recomputes both from the installed packages.
export const FORCE_GRAPH_STYLE_HASHES = [
  "'sha256-jtRRMYY2VbEXuBKbHvqM1/fPT8vazFrEooXdvwUK4y8='", // force-graph
  "'sha256-9xjtvxMT1ApHlgn9ohbh2FNfvK5Tqtzy94BjfXBeMSY='", // float-tooltip
];

export function buildContentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'none'",
    "manifest-src 'self'",
    `script-src ${SCRIPT_SRC_HOSTS.join(' ')} 'nonce-${nonce}' ${CF_PAGES_INLINE_SCRIPT_HASHES.join(' ')}`,
    // Keep attributes separate: allowing style= must not authorize arbitrary
    // stylesheet blocks. Runtime styles use the document nonce (get-nonce).
    `style-src 'self' 'nonce-${nonce}' ${SONNER_STYLE_HASH} ${EMPTY_STYLE_HASH} ${FORCE_GRAPH_STYLE_HASHES.join(' ')}`,
    "style-src-attr 'unsafe-inline'",
    `img-src ${IMG_SRC.join(' ')}`,
    `media-src ${MEDIA_SRC.join(' ')}`,
    `font-src ${FONT_SRC.join(' ')}`,
    `connect-src ${CONNECT_SRC.join(' ')}`,
    `frame-src ${FRAME_SRC.join(' ')}`,
    // 'self', not 'none': the CMS live preview (src/components/cms/editor/
    // PreviewPanel.tsx) iframes our own pages. X-Frame-Options below says
    // SAMEORIGIN so the two agree (browsers honour this over XFO anyway).
    "frame-ancestors 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'upgrade-insecure-requests',
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ].join('; ');
}

// Trusted Types, REPORT-ONLY. Inventories every DOM-XSS sink (innerHTML,
// DOMParser, script src, eval, …) that receives a plain string, without
// blocking anything. No default policy on purpose: one would accept those
// strings silently and the report stream would go empty. Enforce only after
// the reports reach zero and each sink sanitizes through src/lib/sanitize.ts.
// Keep in sync with public/_headers.
export function buildReportOnlyPolicy(): string {
  return [
    "require-trusted-types-for 'script'",
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ].join('; ');
}

// Static headers (non-CSP) applied to every middleware-constructed
// Response. The CSP is dynamic and added separately so callers can
// reuse the same nonce as the HTML rewriter.
export const STATIC_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Permissions-Policy':
    'camera=(self), microphone=(self), display-capture=(self), geolocation=(self), payment=(self), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Reporting-Endpoints': `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"`,
};

/** Generate a 128-bit base64url nonce for per-response CSP. */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  // btoa is available in Workers/Pages runtime.
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Apply STATIC_SECURITY_HEADERS + dynamic CSP onto a Response in-place. */
export function applySecurityHeaders(res: Response, nonce: string): void {
  // A body carrying a per-request nonce must not carry a validator. The shell
  // inherited index.html's static ETag, so the browser revalidated it and the
  // static layer answered 304 with the nonce-less _headers CSP; the browser
  // merged that CSP onto its cached body (old nonce) and blocked the inlined
  // entry stylesheet — every second visit to a URL rendered unstyled.
  res.headers.delete('ETag');
  res.headers.delete('Last-Modified');
  for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) {
    res.headers.set(k, v);
  }
  res.headers.set('Content-Security-Policy', buildContentSecurityPolicy(nonce));
  res.headers.set('Content-Security-Policy-Report-Only', buildReportOnlyPolicy());
}
