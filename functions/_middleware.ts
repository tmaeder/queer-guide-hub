import { HELD_KNOWLEDGE_COVERS, STALE_KNOWLEDGE_COVERS } from '../src/config/heldKnowledgeCovers';
import { publicPagePhoto } from '../src/lib/publicPagePhotos';
import { translatedDetailHead, translatedRouteHead } from './_lib/translatedRoutes';
import { publicDocumentDelivery } from './_lib/publicDocumentDelivery';
import { proxyAppAssociation } from '../supabase/functions/_shared/redirect-app-association-proxy';
/**
 * Pages middleware: rewrites the SPA shell <head> per route so every URL
 * ships its own <title>, <meta name="description">, <link rel="canonical">,
 * absolute OG/Twitter tags, hreflang alternates, and (where appropriate)
 * JSON-LD.
 *
 * For indexable public introductory pages we inject content for all clients.
 * Crawlers also receive route-specific detail content and live hub links;
 * React's createRoot() replaces children on mount so the SPA mounts cleanly
 * over the injected content with no hydration mismatch.
 *
 * Phase 3: detail routes (/news/:slug, /events/:slug, etc.) look up the
 * row in Supabase and override meta/body/JSON-LD with type-specific values.
 * If the row is missing, the middleware returns a real 404 instead of
 * silently serving the SPA shell (which would let the SPA bounce the user
 * to /news with an HTTP 200 — bad for crawlers, bad for users).
 * absolute OG/Twitter tags, hreflang alternates, and (on the homepage or
 * matching detail rows) JSON-LD.
 *
 * Phase 2: for crawler user agents on indexable routes, also injects
 * route-specific body content into <div id="root">. Real users get the SPA
 * shell unchanged; React's createRoot() replaces children on mount, so
 * even when Googlebot's JS-rendering pass runs the SPA mounts cleanly
 * over the injected content with no hydration mismatch (we use createRoot,
 * not hydrateRoot).
 *
 * Phase 3: detail routes (/venues/:slug, /events/:slug, …) look up the
 * row in Supabase and override meta/body/JSON-LD with type-specific
 * values (LocalBusiness, Event, …). Detail responses are cached at the
 * edge for 5 minutes.
 *
 * Phase 3.7: standalone landing pages (/spaces/:tag, /pride/:year,
 * /pride/:year/:city) bypass the SPA shell entirely and return a
 * complete HTML document. These URLs don't exist as SPA routes, so
 * handing them to the SPA would render 404 — a cloaking risk if we then
 * served different content to bots.
 */
import {
  resolveMeta,
  canonicalUrl,
  isIndexable,
  DEFAULT_OG_IMAGE,
  splitLocale,
  startsWithLocale,
  localizedUrl,
  DEFAULT_LOCALE,
} from './_lib/routeMeta';
import { homepageJsonLd, breadcrumbJsonLd, markEdgeJsonLd } from './_lib/jsonLd';
import { datasetJsonLd } from './_lib/datasetJsonLd';
import { getBranding, brandStyleTag, brandingMeta, brandFontPreloads } from './_lib/branding';
import { buildPublicHubLinksHtml } from './_lib/publicHubLinks';
import { indexNowKeyResponse } from './_lib/indexNow';
import { buildBodyHtml, buildNoscriptHtml } from './_lib/routeBody';
import {
  resolveDetailRoute,
  isDetailPath,
  resolveSlugRedirect,
  isPublicDirectoryRedirectTarget,
} from './_lib/detail';
import {
  DirectoryUnavailable,
  directoryUnavailableResponse,
  isDirectorySensitivePath,
} from './_lib/directoryVisibility';
import { cachedDetailRoute } from './_lib/detailCache';
import { spotsCanonical, spotsRedirect } from './_lib/spots';
import { resolveLandingRoute, isOwnedLandingShape } from './_lib/landing';
import { resolveHandleRoute } from './_lib/openWeb';
import { toR2ImageUrl } from '../src/utils/imageHost';
import { bootGuardTag } from './_lib/boot-guard';
import { placeTagEdgeLocation } from './_lib/placeTagRedirect';
import { legacyPathEdgeLocation } from './_lib/legacyPathRedirect';
import { applySecurityHeaders, generateCspNonce } from './_lib/securityHeaders';
import { pageLabel, pageLoadDevice, recordPageLoad } from './_lib/serverPageLoads';
import type { Env } from './_lib/sitemap';
import {
  preferredContent,
  markdownResponse,
  markdownNotFound,
  isKnownAppPath,
  isEdgeEndpoint,
  appRedirect,
} from './_lib/agentHttp';
import { PUBLIC_DOCUMENTS, pageMarkdown } from './_lib/agentContent';
import { STATIC_ROUTE_BODY } from './_lib/routeBody';
import { redirectReportPage, setRedirectReportHeaders } from './_lib/redirectReportPage';
import { trimTrailingSlashes } from '../src/lib/trimTrailingSlashes';
import { rendersVenuesHero, venuesHeroHead } from './_lib/venuesHeroPreload';
import { homeHeroPreload, regionHintMeta, rendersHomeHero } from './_lib/homeHeroPreload';

const heldKnowledgePaths = new Set<string>(
  [...HELD_KNOWLEDGE_COVERS, ...STALE_KNOWLEDGE_COVERS].map(
    (slug) => `/images/knowledge/articles/${slug}.webp`,
  ),
);

// Prefixes that look like static assets. If the SPA catch-all in
// _redirects falls through and we'd otherwise serve index.html for one
// of these, return a real 404 instead — module loaders reject text/html
// for a .js URL ("Expected a JavaScript module") and caches happily
// store HTML under a hashed-asset URL, which then bricks every
// subsequent navigation. See finding F2.
const ASSET_PREFIXES = ['/assets/', '/icons/', '/images/', '/fonts/'];
const ASSET_SUFFIXES = [
  '.js',
  '.mjs',
  '.css',
  '.map',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
];

// Path prefixes the route-meta middleware never touches (no HTML to rewrite).
//
// NOTE (2026-08-01): the asset branch below is mostly DEAD IN PRODUCTION now,
// and that is deliberate. public/_routes.json excludes /assets/, /fonts/,
// /icons/, most /images/ except Knowledge article photos, /og/, /locales/ and the loose static files, so Pages
// serves them without invoking this Function at all.
//
// Why: Pages Functions ARE Workers and bill against the same request quota,
// and Pages runs Functions AHEAD of static assets by default — so every one
// of the ~50 hashed chunks in a cold page load was a billed invocation just
// to reach the pass-through on line ~176. That put a single page view at ~51
// requests, which exhausted the account's free 100k/day cap after roughly
// 1,800 page views and took the whole site down every afternoon with
// `429 error code: 1027` (see the Workers-AI billing memo).
//
// What that costs us: the synthetic-404 guard below no longer runs at the
// edge for excluded paths. public/sw.js still enforces the same rule
// client-side (EXT_CONTENT_TYPES / isResponseValidForUrl), which is what
// actually protects returning users with a stale bundle. Keep the branch —
// it still covers any asset-looking path NOT in the exclude list, and it
// comes straight back if the exclusions are ever narrowed.
const SKIP_PREFIXES = ['/api/', '/functions/', '/xrpc/'];
const SKIP_SUFFIXES = ['.json', '.xml', '.txt'];

function looksLikeAssetPath(pathname: string): boolean {
  if (ASSET_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  return ASSET_SUFFIXES.some((s) => pathname.endsWith(s));
}

const escapeAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

class HtmlLangRewriter {
  constructor(private readonly lang: string) {}
  element(el: Element) {
    el.setAttribute('lang', this.lang);
  }
}

class TitleRewriter {
  constructor(private readonly title: string) {}
  element(el: Element) {
    el.setInnerContent(this.title);
  }
}

class NoscriptRewriter {
  constructor(private readonly html: string) {}
  element(el: Element) {
    el.setInnerContent(this.html, { html: true });
  }
}

class MetaContentRewriter {
  constructor(private readonly content: string) {}
  element(el: Element) {
    el.setAttribute('content', this.content);
  }
}

class ElementRemover {
  element(el: Element) {
    el.remove();
  }
}

/** Inserts markup directly after the matched element (used after <meta charset>). */
class AfterInjector {
  constructor(private readonly html: string) {}
  element(el: Element) {
    el.after(this.html, { html: true });
  }
}

class HeadInjector {
  constructor(private readonly html: string) {}
  element(el: Element) {
    el.append(this.html, { html: true });
  }
}

class RootBodyInjector {
  constructor(private readonly html: string) {}
  element(el: Element) {
    el.setInnerContent(this.html, { html: true });
  }
}

// Stamps the response nonce on authored script and style blocks. Markup
// appended by HeadInjector is not revisited by HTMLRewriter, so branding
// and other injected blocks must include their nonce when constructed.
class ScriptNonceInjector {
  constructor(private readonly nonce: string) {}
  element(el: Element) {
    el.setAttribute('nonce', this.nonce);
  }
}

// Identifies the running deployment, for the SPA-shell subrequest key far
// below. That key MUST change with every deployment — with a constant one a
// stale shell answered `/events` and `/venues` for days.
//
// It used to be `env.CF_PAGES_COMMIT_SHA`, which Cloudflare injects only into
// its OWN Pages builds. This project direct-uploads from GitHub Actions
// (.github/workflows/deploy-pages.yml), declares no such project variable, and
// nothing anywhere would report its absence — so the key almost certainly fell
// back to a bare `/` in production, which is the exact constant key the
// incident was about. The build-time half of the same mistake was measured:
// /build-id.txt served `local-<ms>` on prod because vite.config.ts read that
// same variable (fixed 2026-08-21).
//
// So do not depend on a variable whose presence cannot be observed from
// outside. `/build-id.txt` is emitted into dist/ by vite.config.ts on EVERY
// build, which makes it part of the same deployment as the shell we are about
// to fetch — it cannot be present-but-stale or absent-but-silent.
//
// Memoized per isolate: the extra subrequest is paid at most once per isolate,
// and only on the fallback path. A new deployment gets new isolates, so the
// memo can never outlive the build it names.
let cachedBuildKey: string | null | undefined;

async function getBuildKey(env: Env, request: Request): Promise<string | null> {
  if (cachedBuildKey !== undefined) return cachedBuildKey;
  try {
    const res = await env.ASSETS.fetch(new URL('/build-id.txt', request.url).toString());
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    // If the file is missing, Pages' built-in fallback answers with the SPA
    // shell at 200 — so an unguarded read would key the deployment on a whole
    // HTML document. The content-type test is what stops that; it is the same
    // guard src/utils/buildVersion.ts applies to the same file.
    if (res.ok && !ct.includes('text/html')) {
      const id = (await res.text()).trim();
      if (id) return (cachedBuildKey = id);
    }
  } catch {
    // Fall through to the env var. Never let this throw: failing to key the
    // subrequest degrades to the old behaviour, failing to SERVE it 404s
    // every deep route.
  }
  cachedBuildKey = env.CF_PAGES_COMMIT_SHA ?? null;
  return cachedBuildKey;
}

const handleRequest: PagesFunction<Env> = async (context) => {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const { pathname } = url;

  const indexNow = indexNowKeyResponse(request, env.INDEXNOW_KEY);
  if (indexNow) return indexNow;

  const association = await proxyAppAssociation(request, env);
  if (association) return association;

  // Per-request CSP nonce. Generated up front so both the HTML rewriter
  // and any synthetic 404 we may emit share the same value.
  const cspNonce = generateCspNonce();

  if (
    SKIP_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    SKIP_SUFFIXES.some((suffix) => pathname.endsWith(suffix))
  ) {
    const machine = await next();
    // Preserve native JSON/XML, redirects and upstream failures. A successful
    // HTML SPA fallback is never a valid machine-readable file or API route.
    if (
      !(machine.headers.get('Content-Type') ?? '').includes('text/html') ||
      ![200, 404].includes(machine.status)
    )
      return machine;
    if (preferredContent(request.headers.get('Accept')) === 'markdown') return markdownNotFound();
    const missing = new Response(notFoundHtml(pathname, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        Vary: 'Accept',
        'Cache-Control': 'no-store',
      },
    });
    applySecurityHeaders(missing, cspNonce);
    return missing;
  }

  if (isEdgeEndpoint(pathname)) return next();

  const isAssetLikePath = looksLikeAssetPath(pathname);

  // Static-asset paths: let the CF Pages static handler answer. If the
  // file exists we hand the response through untouched (the static
  // handler sets the right Content-Type and the _headers rules apply).
  // If the SPA catch-all in _redirects has rewritten the response to
  // index.html (text/html), convert it into a real 404 — see F2.
  if (isAssetLikePath) {
    // Pages can return an older static copy even after a URL purge.
    if (heldKnowledgePaths.has(pathname)) return notFoundAssetResponse(pathname, cspNonce);
    const assetResponse = await next();
    const assetCt = (assetResponse.headers.get('content-type') ?? '').toLowerCase();
    if (assetCt.includes('text/html')) {
      return notFoundAssetResponse(pathname, cspNonce);
    }
    return assetResponse;
  }

  // Strip the optional /:locale prefix so route resolution operates on the
  // canonical (default-locale) path. Each translated URL keeps its own
  // self-canonical and exposes hreflang alternates to its 10 siblings.
  const { locale, basePath } = splitLocale(pathname);
  const representation = preferredContent(request.headers.get('Accept'));
  const cleanPath = trimTrailingSlashes(basePath) || '/';
  const redirect = appRedirect(cleanPath, locale, url.search);
  if (redirect) return new Response(null, { status: 301, headers: { Location: redirect } });
  // Legacy URL shapes (/places/:slug, /cities/:slug, /countries/:slug,
  // /rights/:slug, merged /villages/:slug) whose `_redirects` rules do not
  // reach production. See _lib/legacyPathRedirect.ts.
  const legacyLocation = legacyPathEdgeLocation(basePath, locale, DEFAULT_LOCALE, url.search);
  if (legacyLocation) {
    return new Response(null, {
      status: 301,
      headers: { Location: legacyLocation, 'Cache-Control': 'public, s-maxage=3600, max-age=600' },
    });
  }
  // Spots URL switch (off by default): /venues/:slug and /organizations/:slug -> /spots/:slug.
  const spotTarget = spotsRedirect(env, cleanPath, locale, url.search);
  if (spotTarget) {
    const renamedTarget = await resolveSlugRedirect(env, cleanPath);
    if (!renamedTarget && !(await isPublicDirectoryRedirectTarget(env, cleanPath))) {
      const hidden = new Response(notFoundHtml(cleanPath, cspNonce), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
      applySecurityHeaders(hidden, cspNonce);
      return hidden;
    }
    const location = renamedTarget
      ? (spotsRedirect(env, renamedTarget, locale, url.search) ?? spotTarget)
      : spotTarget;
    return new Response(null, {
      status: 301,
      headers: { Location: location, 'Cache-Control': 'no-store' },
    });
  }

  // Public HTTP clients receive the same content as crawlers. Negotiate only
  // explicit, public introductory pages, never private/member or gated data.
  const publicPage = Object.hasOwn(STATIC_ROUTE_BODY, cleanPath)
    ? STATIC_ROUTE_BODY[cleanPath]
    : undefined;
  const document = Object.hasOwn(PUBLIC_DOCUMENTS, cleanPath)
    ? PUBLIC_DOCUMENTS[cleanPath]
    : undefined;
  const negotiated = !!publicPage || !!document;
  if (negotiated && representation === null) {
    return new Response('Supported representations: text/html, text/markdown. See /docs.', {
      status: 406,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', Vary: 'Accept' },
    });
  }
  if (negotiated && representation === 'markdown') {
    const response = markdownResponse(document?.markdown ?? pageMarkdown(publicPage!));
    return request.method === 'HEAD' ? new Response(null, response) : response;
  }
  function deliverDocument(response: Response, publicDetail = false) {
    const device = pageLoadDevice(request, cleanPath, response);
    if (device)
      context.waitUntil(
        recordPageLoad(
          env,
          device,
          request.cf?.country,
          pageLabel(cleanPath, publicDetail),
          request.headers,
        ),
      );
    return response;
  }

  if (document) {
    const escape = (text: string) =>
      text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const photo = publicPagePhoto(cleanPath.slice(1));
    const photoHtml = photo
      ? `<figure style="margin:2rem 0"><img src="${escape(photo.src)}" srcset="${escape(photo.srcSet)}" sizes="(max-width:768px) 100vw, 1024px" alt="${escape(photo.alt)}" width="1600" height="1000" style="width:100%;height:auto;max-height:360px;object-fit:cover;border-radius:8px" decoding="async"><figcaption style="font-size:.75rem"><a href="${escape(photo.source)}">${escape(photo.credit ?? '')}</a></figcaption></figure>`
      : '';
    const sections = document.markdown
      .split('\n\n')
      .map((block) => {
        if (block.startsWith('# ')) return `<h1>${escape(block.slice(2))}</h1>${photoHtml}`;
        if (block.startsWith('## ')) return `<h2>${escape(block.slice(3))}</h2>`;
        // The full Markdown stays readable in HTML with links and commands.
        return `<p style="white-space:pre-wrap">${escape(block).replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g, '<a href="$2">$1</a>')}</p>`;
      })
      .join('\n');
    const response = new Response(
      request.method === 'HEAD'
        ? null
        : `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(document.title)}</title><meta name="description" content="${escape(document.description)}"><link rel="canonical" href="https://queer.guide${cleanPath}"><style nonce="${cspNonce}">body{font:1rem/1.7 system-ui,sans-serif;max-width:64rem;margin:3rem auto;padding:0 1.5rem}a{color:inherit}p{overflow-wrap:anywhere}</style></head><body><main>${sections}</main></body></html>`,
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          Vary: 'Accept',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      },
    );
    applySecurityHeaders(response, cspNonce);
    return deliverDocument(response);
  }

  // `_redirects` stops applying rules after this project's 100th entry. The
  // place-tag block straddles that boundary, so later slugs otherwise return
  // the SPA shell with HTTP 200 and redirect only after JavaScript boots.
  // Resolve the complete shared map here as a durable edge fallback. Earlier
  // static rules never reach middleware; handling all entries keeps the two
  // execution paths equivalent and also gives locale-prefixed URLs a real 301.
  const placeTagLocation = placeTagEdgeLocation(basePath, locale, DEFAULT_LOCALE, url.search);
  if (placeTagLocation) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: placeTagLocation,
        'Cache-Control': 'public, s-maxage=3600, max-age=600',
      },
    });
  }

  // A doubled locale prefix (`/fr/fr/places`, `/it/fr/history`). `splitLocale`
  // strips one, leaving a basePath that still starts with a locale — not a
  // real route, but not a detail path either, so the hard-404 below never saw
  // it and the SPA shell went out at HTTP 200. An indexable 200 then emits an
  // hreflang alternate per locale, each one re-advertising the stray segment,
  // so one bad URL minted ten more and crawlers kept recycling them. Verified
  // on prod: `/fr/fr/places` returned 200 and advertised `/es/fr/places`,
  // `/it/fr/places`, … with no robots meta.
  //
  // This must run BEFORE resolveLandingRoute, or `/fr/fr/pride/2026` resolves
  // a real landing page off the stripped basePath and publishes it under the
  // doubled URL. Same treatment as isOwnedLandingShape below, for the same
  // reason: a soft 404 at 200 is worse than a hard one.
  if (startsWithLocale(basePath)) {
    if (representation === 'markdown') return markdownNotFound();
    const doubledNotFound = new Response(notFoundHtml(basePath, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, s-maxage=60, max-age=30',
        Vary: 'Accept',
      },
    });
    applySecurityHeaders(doubledNotFound, cspNonce);
    return doubledNotFound;
  }

  // Phase 3.7: standalone landing pages (/spaces/:tag, /pride/:year,
  // /pride/:year/:city) bypass the SPA shell and return a complete HTML
  // document.
  const landing = await resolveLandingRoute(env, basePath);
  if (landing) {
    // Standalone documents bypass the SPA rewriter. Stamp their authored
    // styles and JSON-LD too, without buffering the body.
    const secured = new HTMLRewriter()
      .on('script, style', new ScriptNonceInjector(cspNonce))
      .transform(landing);
    applySecurityHeaders(secured, cspNonce);
    return deliverDocument(secured);
  }

  // A /pride/:year/:city (or /region/:slug) URL this module declined — an
  // out-of-range year, or a city with nothing on it. The SPA has no route for
  // the two-segment form, so without this it renders its catch-all not-found at
  // HTTP 200, and Google keeps a soft 404 while it drops a real one. These URLs
  // were advertised until 2026-09-10, so they will be recrawled.
  if (isOwnedLandingShape(basePath)) {
    if (representation === 'markdown') return markdownNotFound();
    const landingNotFound = new Response(notFoundHtml(basePath, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, s-maxage=60, max-age=30',
        Vary: 'Accept',
      },
    });
    applySecurityHeaders(landingNotFound, cspNonce);
    return landingNotFound;
  }

  // Bluesky-style /@handle profile links. Unknown handles hard-404 (the SPA
  // would otherwise render its catch-all at 200); renamed handles 301.
  const handleRoute = await resolveHandleRoute(env, basePath);
  if (handleRoute?.status === 404) {
    const handleNotFound = new Response(notFoundHtml(basePath, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, s-maxage=60, max-age=30',
        Vary: 'Accept',
      },
    });
    applySecurityHeaders(handleNotFound, cspNonce);
    return handleNotFound;
  }
  if (handleRoute?.status === 301) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: locale
          ? localizedUrl(locale, handleRoute.location)
          : canonicalUrl(handleRoute.location),
        'Cache-Control': 'public, s-maxage=300, max-age=60',
      },
    });
  }

  if (!isKnownAppPath(cleanPath) && !isDetailPath(cleanPath)) {
    if (representation === 'markdown') return markdownNotFound();
    const unknown = new Response(notFoundHtml(basePath, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        Vary: 'Accept',
        'Cache-Control': 'no-store',
      },
    });
    applySecurityHeaders(unknown, cspNonce);
    return unknown;
  }

  // Never let the static layer answer the document with a 304: its headers
  // carry the nonce-less _headers CSP, and the bail-out below would return it
  // as-is (see applySecurityHeaders). A browser still holding a pre-fix ETag
  // would otherwise keep revalidating into the same broken merge.
  const documentRequest = new Request(request);
  documentRequest.headers.delete('If-None-Match');
  documentRequest.headers.delete('If-Modified-Since');
  let response = await next(documentRequest);
  if (basePath.startsWith('/share/redirect-report/') || basePath === '/share/media-folder') {
    response = new Response(response.body, response);
    setRedirectReportHeaders(response.headers);
  }
  let contentType = response.headers.get('content-type') ?? '';

  // SPA fallback. With a Pages Function claiming `/*`, the `_redirects`
  // rule `/*  /index.html  200` is bypassed: the static-asset layer
  // returns the built-in 404 page for any path that isn't an actual
  // file. Refetch the SPA shell so React Router can render the route.
  //
  // Fetch `/` rather than `/index.html` — CF Pages redirects
  // `/index.html` → `/` (308) and `env.ASSETS.fetch` does NOT auto-follow,
  // which made the original fallback silently fail (indexResponse.ok =
  // false on a 308) and 404-ed every deep route. See feedback 81017609.
  //
  // Detail routes that look like SPA routes but have no matching DB row
  // still 404 — that branch runs after this block.
  // A 404 is NOT the only way we end up needing the shell. Measured on prod
  // 2026-08-04: Pages' static layer held an aged object for the exact path
  // `/events` and answered it with **200**, so this branch was skipped
  // entirely and the middleware rewrote that stale body — injecting a fresh
  // canonical, nonce and boot guard into a document referencing
  // `index-BQ4YSaoC.js`, a chunk later deploys had deleted. The page rendered
  // blank while every server-side signal looked healthy.
  //
  // `age` is the discriminator, and it is a reliable one: our own Functions
  // (news/[slug], the landing routes) build their HTML per request and never
  // emit `age`, so its presence means this body came from a cached static
  // object rather than from code. The same object also carried
  // `x-robots-tag: noindex` and `accept-ranges` — which is what made this look
  // like a CDN fault for days, since `age: 270870` alongside
  // `cf-cache-status: DYNAMIC` reads as a contradiction. Serving a stale SPA
  // shell is never correct: it is always safe to replace it with the current
  // one, because the shell is identical for every SPA route.
  const servedStaleShell =
    response.status === 200 && contentType.includes('text/html') && response.headers.has('age');

  if ((response.status === 404 || servedStaleShell) && contentType.includes('text/html')) {
    // Key this subrequest to the running deployment. With a bare `/` the key
    // never changes across deploys, and a stale shell answered it for days:
    // `/events` and `/venues` served a ~3-day-old document (age: 265967)
    // referencing `index-BQ4YSaoC.js`, a chunk later deploys had deleted.
    // Pages then answers that dead /assets/ URL with index.html at 200
    // text/html, the browser refuses it as a module, and #root stays empty —
    // a blank page. The homepage was fine throughout because a direct hit on
    // `/` never goes through this branch, which is why the fault looked
    // per-route and unreproducible.
    const buildKey = await getBuildKey(env, request);
    const shellUrl = new URL('/', request.url);
    if (buildKey) shellUrl.searchParams.set('__build', buildKey);
    let indexResponse = await env.ASSETS.fetch(shellUrl.toString());
    // A query string must never cost us the shell: if this Pages runtime
    // treats `/?__build=…` as a miss, fall back to the bare path rather than
    // letting every deep route 404.
    if (!indexResponse.ok && buildKey) {
      indexResponse = await env.ASSETS.fetch(new URL('/', request.url).toString());
    }
    if (indexResponse.ok) {
      // Copy ONLY what this response legitimately owns. The previous code
      // passed `indexResponse.headers` through wholesale, which published the
      // subrequest's own cache metadata — `age`, `accept-ranges` — and, worse,
      // an `x-robots-tag: noindex` that nothing in this repo sets, on real
      // indexable pages. Those leaked headers are also what made the fault
      // read as a CDN cache problem for days: an `age` of 265967 on a
      // `cf-cache-status: DYNAMIC` response is a contradiction, so every
      // purge (including purge_everything, and a dashboard purge) was aimed
      // at a cache that never held it.
      const shellHeaders = new Headers();
      const shellCt = indexResponse.headers.get('content-type');
      if (shellCt) shellHeaders.set('content-type', shellCt);
      shellHeaders.set('cache-control', 'public, max-age=0, must-revalidate');
      response = new Response(indexResponse.body, {
        status: 200,
        headers: shellHeaders,
      });
      contentType = response.headers.get('content-type') ?? '';
    }
  }

  if (!contentType.includes('text/html')) return response;
  // Bail on non-200 responses — error pages, redirects, and 410 Gone
  // (functions/news/[slug].ts) ship complete HTML that the head-rewriter
  // would clobber.
  if (response.status !== 200) return response;

  const reportPage = await redirectReportPage(env, request, basePath);
  const pathIndexable = reportPage ? reportPage.indexable : isIndexable(basePath);

  // Detail routes look up the row in Supabase and override meta/body/JSON-LD.
  // Returns null if the path isn't a detail route OR the row isn't found.
  // The result is the same for every visitor (it never sees the request), so
  // it is shared through the edge cache; the document around it is not.
  const detail =
    handleRoute?.status === 200
      ? handleRoute.detail
      : isDetailPath(basePath)
        ? await cachedDetailRoute(context, basePath, locale, await getBuildKey(env, request), () =>
            resolveDetailRoute(env, basePath, locale),
          )
        : await resolveDetailRoute(env, basePath, locale);

  // Published branding overrides (site_branding, /admin/design). Memoized
  // 60s per isolate; null (fetch failure or kill-switch) = stock site.
  const branding = await getBranding(env);
  const bMeta = brandingMeta(branding);

  // /venues hub: preload the featured hero and name the venue it shows (see
  // venuesHeroPreload.ts). Null when the hero will not render or nothing can
  // be preloaded; never blocks the page past its own short timeout.
  const venuesHero = rendersVenuesHero(basePath, url.searchParams)
    ? await venuesHeroHead(env)
    : null;

  // Homepage: preload the hero photo for the visitor's IP city, the same city
  // the SPA's region ladder lands on for a signed-out first visit (see
  // homeHeroPreload.ts). Answers from cache only; a miss is filled after the
  // response, so it never delays the first byte.
  const homeHero = rendersHomeHero(basePath, url.searchParams)
    ? await homeHeroPreload(context, await getBuildKey(env, request))
    : null;

  // Per-row indexability (P1.1): seo_indexable=false on the row vetoes
  // indexing even if the path is otherwise indexable.
  const indexable = pathIndexable && (detail ? detail.indexable !== false : true);

  // Hard 404 for unknown detail slugs. We only return 404 when the path
  // *looks like* a detail route — for non-detail paths a null detail just
  // means "no override needed" and the SPA renders normally.
  if (!detail && isDetailPath(basePath)) {
    // Renamed-venue 301 before the hard 404 — keeps link equity for merged slugs.
    const redirectTarget = await resolveSlugRedirect(env, basePath);
    if (redirectTarget) {
      const location = locale ? localizedUrl(locale, redirectTarget) : canonicalUrl(redirectTarget);
      return new Response(null, {
        status: 301,
        headers: {
          Location: location,
          'Cache-Control': isDirectorySensitivePath(basePath)
            ? 'no-store'
            : 'public, s-maxage=3600, max-age=600',
        },
      });
    }
    if (representation === 'markdown') return markdownNotFound();
    const notFound = new Response(notFoundHtml(basePath, cspNonce), {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': isDirectorySensitivePath(basePath)
          ? 'no-store'
          : 'public, s-maxage=60, max-age=30',
        Vary: 'Accept',
      },
    });
    applySecurityHeaders(notFound, cspNonce);
    return notFound;
  }

  const translated = reportPage
    ? null
    : detail
      ? translatedDetailHead(detail.canonicalPath ?? basePath, locale, detail.translatedLocales)
      : translatedRouteHead(cleanPath, locale);
  const baseMeta = reportPage?.meta ?? detail?.meta ?? resolveMeta(basePath, bMeta);
  const meta = translated?.meta ? { ...baseMeta, ...translated.meta } : baseMeta;
  // Locale-prefixed URLs canonicalise to the English page. Entity content
  // (descriptions, edge meta, bot body) is English-only — measured 2026-11-22,
  // 0 of 10.9k indexable cities and 1k of 103k venues carry a translated
  // description — so /de/venues/x was a self-canonical duplicate of
  // /venues/x, ×10 locales. Re-introduce per-locale canonicals + hreflang
  // only for rows whose content is actually translated.
  // Translated routes (translatedRoutes.ts) are the exception: each locale URL
  // is its own page, so it self-canonicalises and lists its siblings.
  const canonical = translated?.canonical ?? canonicalUrl(detail?.canonicalPath ?? basePath);
  const ogImage = toR2ImageUrl(meta.ogImage ?? bMeta.og_image_url ?? DEFAULT_OG_IMAGE);
  // og:type defaults to 'website'; a detail builder opts in to article /
  // profile / product for the types where that is true (news, guides,
  // people, listings). It would be wrong for a city or a venue.
  const ogType = detail?.ogType ?? 'website';

  // Tags appended to <head>. Append (rather than replace) so duplicates from
  // the source HTML are tolerated; crawlers honor the *last* tag.
  // Tags appended to <head>. We append rather than replace for og:* /
  // twitter:* because the source HTML may also have them — duplicates
  // are tolerated by crawlers but we want the *last* tag to win, which
  // append guarantees.
  const headInjections: string[] = [
    // Blank-page boot guard. index.html ships an identical inline copy, which
    // covers documents built after it landed; this injection is what reaches
    // an OLDER document, whose body predates the guard and so can never
    // recover on its own. Both are no-ops when the page boots normally, and
    // the shared window.__qgBootGuard sentinel keeps the two from
    // double-reloading when both are present. See _lib/boot-guard.ts.
    bootGuardTag(cspNonce),
    `<link rel="canonical" href="${escapeAttr(canonical)}">`,
    `<meta property="og:url" content="${escapeAttr(canonical)}">`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}">`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}">`,
    `<meta property="og:image" content="${escapeAttr(ogImage)}">`,
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:site_name" content="${escapeAttr(bMeta.site_name ?? 'Queer Guide')}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:site" content="${escapeAttr(bMeta.twitter_handle ?? '@queerguide')}">`,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}">`,
    `<meta name="twitter:image" content="${escapeAttr(ogImage)}">`,
  ];

  // Tells the SPA the spots URL switch is on (see functions/_lib/spots.ts).
  if (spotsCanonical(env)) headInjections.push('<meta name="qg-spots-canonical" content="1">');
  if (translated && indexable) headInjections.push(...translated.alternates);
  if (!indexable) {
    headInjections.push('<meta name="robots" content="noindex,nofollow">');
  } else if (reportPage) {
    headInjections.push('<meta name="robots" content="index,follow">');
  }

  if (basePath === '/' || basePath === '') {
    // Marked too: Queer Guide's own Organization block must not follow the
    // visitor onto an organisation page.
    headInjections.push(markEdgeJsonLd(homepageJsonLd(bMeta), url.pathname));
  }
  if (detail?.jsonLd) {
    // Marked with the path it describes: the SPA drops these once it navigates
    // away, and skips emitting a duplicate of the same @type (src/hooks/useMeta.ts).
    headInjections.push(markEdgeJsonLd(detail.jsonLd, url.pathname));
  }
  if (venuesHero) {
    headInjections.push(venuesHero.meta);
  }
  // The visitor's IP region for the SPA's IP rung (src/lib/edgeRegionHint.ts),
  // so the homepage hero does not wait on /api/geo and two lookups.
  if (homeHero) {
    headInjections.push(regionHintMeta(homeHero.region));
  }
  // Dataset for the hub pages that publish citable data. '' everywhere else.
  // Gated on indexable for the same reason as the breadcrumb below.
  if (indexable && !detail) {
    const dataset = await datasetJsonLd(env, basePath);
    // Marked like the detail JSON-LD above so the SPA defers to it
    // (src/hooks/useMeta.ts EDGE_CANONICAL_TYPES) instead of adding a second Dataset.
    if (dataset) headInjections.push(markEdgeJsonLd(dataset, url.pathname));
  }
  // oEmbed discovery (https://oembed.com §4) for shareable detail pages.
  if (detail && indexable) {
    headInjections.push(
      `<link rel="alternate" type="application/json+oembed" href="${escapeAttr(`${canonicalUrl('/api/oembed')}?url=${encodeURIComponent(canonical)}`)}">`,
    );
  }
  // BreadcrumbList for detail pages. Gated on `indexable` because it is a
  // rich-result signal, and emitting one on a page carrying noindex — a gated
  // venue's sign-in fallback, a deindexed row — advertises a trail to something
  // we are deliberately keeping out of the index. Returns '' for any path it
  // does not recognise, so non-detail routes are unaffected.
  if (detail && indexable) {
    const crumbs = breadcrumbJsonLd(basePath, meta.title);
    // Marked like the detail JSON-LD: the SPA's BreadcrumbBar replaces it with
    // its fuller trail instead of adding a second BreadcrumbList.
    if (crumbs) headInjections.push(markEdgeJsonLd(crumbs, url.pathname));
  }

  // Branding overrides: theme-color metas (last matching tag wins over the
  // static ones in index.html) and the token override style block. The style
  // is appended at the very end of <head> so it lands after the Vite CSS
  // <link> and wins the custom-property cascade.
  if (bMeta.theme_color_light) {
    headInjections.push(
      `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${escapeAttr(bMeta.theme_color_light)}">`,
    );
  }
  if (bMeta.theme_color_dark) {
    headInjections.push(
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${escapeAttr(bMeta.theme_color_dark)}">`,
    );
  }
  const brandStyle = brandStyleTag(branding, cspNonce);
  if (brandStyle) {
    headInjections.push(brandStyle);
  }
  for (const preload of brandFontPreloads(branding)) {
    headInjections.push(preload);
  }

  const rewriter = new HTMLRewriter()
    .on('html', new HtmlLangRewriter(locale))
    .on('title', new TitleRewriter(meta.title))
    .on('meta[name="description"]', new MetaContentRewriter(meta.description))
    // index.html contains generic social tags. Remove them before appending
    // route-specific values so browser clients and validators see one
    // authoritative tag rather than two identical-but-competing entries.
    .on('meta[property="og:url"]', new ElementRemover())
    .on('meta[property="og:title"]', new ElementRemover())
    .on('meta[property="og:description"]', new ElementRemover())
    .on('meta[property="og:image"]', new ElementRemover())
    .on('meta[property="og:type"]', new ElementRemover())
    .on('meta[property="og:site_name"]', new ElementRemover())
    .on('meta[name="twitter:card"]', new ElementRemover())
    .on('meta[name="twitter:site"]', new ElementRemover())
    .on('meta[name="twitter:title"]', new ElementRemover())
    .on('meta[name="twitter:description"]', new ElementRemover())
    .on('meta[name="twitter:image"]', new ElementRemover())
    .on('script, style', new ScriptNonceInjector(cspNonce))
    .on('head', new HeadInjector(headInjections.join('\n    ')));
  // Hero-image preloads (destination detail pages, the /venues hub) go right
  // after <meta name="viewport">, ahead of the stylesheet and module preloads
  // that HeadInjector's end-of-head position would put them behind: the hero is
  // the LCP element and nothing else on the page can discover it before the JS
  // graph has run. Not gated on `indexable` — it is a loading hint for humans.
  //
  // AFTER THE VIEWPORT META, not after <meta charset>: the preload picks its
  // candidate from `imagesizes` (e.g. 100vw) when the parser reaches it. Before
  // the viewport meta, mobile Chrome still lays out at its 980px default, so a
  // 412px phone preloaded the 1200w image and the <img> then fetched 800w as
  // well — every hero downloaded twice (Lighthouse mobile, 2026-11-20).
  const preloads = [
    ...(detail?.preloads ?? []),
    ...(venuesHero ? [venuesHero.preload] : []),
    ...(homeHero?.preload ? [homeHero.preload] : []),
  ];
  if (preloads.length) {
    rewriter.on('meta[name="viewport"]', new AfterInjector('\n    ' + preloads.join('\n    ')));
  }
  if (reportPage) rewriter.on('meta[name="robots"]', new ElementRemover());

  // P3.3 — per-route noscript fallback. Crisis routes keep the global
  // crisis-hotline default that ships in index.html (buildNoscriptHtml
  // returns null for them). Other indexable routes get a route-specific
  // summary + internal links so pre-JS visitors see meaningful content.
  const noscriptHtml = indexable ? reportPage?.body || buildNoscriptHtml(basePath) : null;
  if (noscriptHtml) {
    rewriter.on('noscript', new NoscriptRewriter(noscriptHtml));
  }

  let hubLinked = false;
  if (reportPage?.indexable) {
    rewriter.on('#root', new RootBodyInjector(reportPage.body));
  } else if (indexable) {
    const bodyHtml =
      detail?.body ?? buildBodyHtml(basePath, { title: meta.title, description: meta.description });
    // Unidentified crawlers (including Brave) need the same public discovery
    // links. Cache only the public fragment, never nonce-bearing page HTML.
    const hubHtml = detail
      ? ''
      : await buildPublicHubLinksHtml(context, basePath, await getBuildKey(env, request));
    hubLinked = hubHtml.length > 0;
    rewriter.on('#root', new RootBodyInjector(bodyHtml + hubHtml));
  }

  const rewritten = rewriter.transform(response);
  applySecurityHeaders(rewritten, cspNonce);
  if (negotiated) rewritten.headers.append('Vary', 'Accept');

  // Detail pages are dynamic but the row content changes infrequently —
  // let the edge cache hold for 5 minutes to bound Supabase load.
  if (detail) {
    rewritten.headers.set('Cache-Control', 'public, s-maxage=300, max-age=60');
  } else if (hubLinked) {
    // Public link fragments use Cache API separately; page nonces stay fresh.
    rewritten.headers.set('Cache-Control', 'public, s-maxage=600, max-age=0, must-revalidate');
  }
  if (isDirectorySensitivePath(basePath) || detail?.liveDirectoryPlace)
    rewritten.headers.set('Cache-Control', 'no-store');
  // The region hint is this visitor's location: no shared cache may keep it.
  if (homeHero) {
    rewritten.headers.set('Cache-Control', 'private, max-age=0, must-revalidate');
  }

  if (basePath.startsWith('/share/redirect-report/') || basePath === '/share/media-folder') {
    setRedirectReportHeaders(rewritten.headers, indexable);
  }
  return deliverDocument(
    publicDocumentDelivery(request, basePath, rewritten),
    Boolean(detail && indexable && isDetailPath(cleanPath)),
  );
};

export const onRequest: PagesFunction<Env> = async (context) => {
  try {
    return await handleRequest(context);
  } catch (error) {
    if (!(error instanceof DirectoryUnavailable)) throw error;
    const response = directoryUnavailableResponse();
    applySecurityHeaders(response, generateCspNonce());
    return response;
  }
};

type NotFoundKind = {
  title: string;
  heading: string;
  body: string;
  backLabel: string;
  backHref: string;
  /** HSL channel triple of the line this kind rides, for the dead-end artwork.
   *  Must match a `--track-*` in src/index.css; omitted = an ink line. */
  track?: string;
};

/** Mirrors SEGMENT_TYPE in src/pages/NotFound.tsx — the SPA renders this same
 *  404 for client-side navigations, and the two must tell one story. Tracks
 *  mirror ROUTE_BULLET_MAP in src/components/transit/routeBulletMap.ts. */
const NOT_FOUND_KINDS: Record<string, NotFoundKind> = {
  personality: {
    title: 'Person not found',
    heading: 'Nobody at this stop.',
    body: "The person you're looking for was moved, removed, or never existed.",
    backLabel: 'Back to people',
    backHref: '/personalities',
    track: '330 100% 56%',
  },
  news: {
    title: 'Article not found',
    heading: 'No article at this stop.',
    body: "The article you're looking for was moved or removed.",
    backLabel: 'Back to news',
    backHref: '/news',
    track: '193 100% 45%',
  },
  venue: {
    title: 'Venue not found',
    heading: 'No venue at this stop.',
    body: "The venue you're looking for was moved or removed.",
    backLabel: 'Browse venues',
    backHref: '/venues',
    track: '330 100% 56%',
  },
  event: {
    title: 'Event not found',
    heading: 'No event at this stop.',
    body: "The event you're looking for was moved or removed.",
    backLabel: 'Browse events',
    backHref: '/events',
    track: '193 100% 45%',
  },
  hotel: {
    title: 'Hotel not found',
    heading: 'No hotel at this stop.',
    body: "The hotel you're looking for was moved or removed.",
    backLabel: 'Browse hotels',
    backHref: '/hotels',
    track: '50.1 100% 50%',
  },
  city: {
    title: 'City not found',
    heading: 'No city at this stop.',
    body: "The city you're looking for was moved or removed.",
    backLabel: 'Browse cities',
    backHref: '/cities',
    track: '135.6 74.5% 52.4%',
  },
  country: {
    title: 'Country not found',
    heading: 'No country at this stop.',
    body: "The country you're looking for was moved or removed.",
    backLabel: 'Browse destinations',
    backHref: '/travel',
    track: '50.1 100% 50%',
  },
  village: {
    title: 'District not found',
    heading: 'No district at this stop.',
    body: "The district you're looking for was moved or removed.",
    backLabel: 'Browse destinations',
    backHref: '/travel',
    track: '135.6 74.5% 52.4%',
  },
  marketplace: {
    title: 'Product not found',
    heading: 'No product at this stop.',
    body: "The product you're looking for was moved or removed.",
    backLabel: 'Browse the marketplace',
    backHref: '/marketplace',
    track: '50.1 100% 50%',
  },
};

function notFoundKindFor(pathname: string): NotFoundKind {
  // Match /<segment>/<slug>; segment normalized to a singular kind key.
  const m = pathname.match(/^\/([^/]+)\//);
  const segRaw = (m?.[1] ?? '').toLowerCase();
  if (segRaw.startsWith('personalit')) return NOT_FOUND_KINDS.personality;
  if (segRaw === 'news') return NOT_FOUND_KINDS.news;
  if (segRaw.startsWith('venue')) return NOT_FOUND_KINDS.venue;
  if (segRaw.startsWith('event')) return NOT_FOUND_KINDS.event;
  if (segRaw.startsWith('hotel')) return NOT_FOUND_KINDS.hotel;
  if (segRaw === 'city' || segRaw === 'cities') return NOT_FOUND_KINDS.city;
  if (segRaw === 'country' || segRaw === 'countries') return NOT_FOUND_KINDS.country;
  if (segRaw.startsWith('village')) return NOT_FOUND_KINDS.village;
  if (segRaw === 'marketplace') return NOT_FOUND_KINDS.marketplace;
  return {
    title: 'Page not found',
    heading: 'No stop here.',
    body: "The page you're looking for was moved or removed.",
    backLabel: 'Home',
    backHref: '/',
  };
}

// Synthetic 404 for missing static-asset paths. Body is plain text so
// a JS/CSS module loader hitting this URL fails with a clear "404",
// not "Expected JavaScript module but received text/html". Security
// headers are applied so even error responses carry CSP (finding F6).
function notFoundAssetResponse(pathname: string, nonce: string): Response {
  const res = new Response(`404 Not Found: ${pathname}\n`, {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      // Don't let edges or browsers cache a 404 for a hashed asset:
      // a follow-up deploy may legitimately republish the file.
      'Cache-Control': 'no-store',
    },
  });
  applySecurityHeaders(res, nonce);
  return res;
}

/** The failed slug — the ghost station's name. Decoded so `%20` reads as a
 *  space rather than as machine noise; falls back to the raw path. */
function ghostStationLabel(pathname: string): string {
  const segs = pathname.split('?')[0].split('/').filter(Boolean);
  const last = segs[segs.length - 1];
  if (!last) return pathname;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * The edge 404 — a standalone document, and for any detail route hit directly
 * or by a crawler it is the ONLY 404 a visitor sees. The React page never runs
 * here, so this has to carry the design system on its own: paper and ink, the
 * self-hosted display face, squared corners, and the same dead-end-track story
 * as src/components/transit/DeadEndTrack.tsx.
 *
 * Colours are HSL channel triples copied from `:root` in src/index.css rather
 * than hex, so the two can be compared literally — this file is in ESLint's
 * ignore list, so the design rules do not guard it and
 * src/test/__tests__/edgeNotFoundTokens.test.ts does instead.
 *
 * CSP: the inline stylesheet carries the response nonce, and
 * `font-src 'self'` covers the two woff2 files. There is
 * deliberately no script here at all.
 */
function notFoundHtml(pathname: string, nonce: string): string {
  const safePath = escapeAttr(pathname);
  const kind = notFoundKindFor(pathname);
  const track = kind.track ?? '0 0% 6.7%';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="hsl(0 0% 96.1%)">
<title>${escapeAttr(kind.title)} · Queer Guide</title>
<link rel="canonical" href="https://queer.guide${safePath}">
<style nonce="${nonce}">
  @font-face { font-family: 'Anton'; font-style: normal; font-weight: 400; font-display: swap; src: url('/fonts/anton/anton-latin-wght-normal.woff2') format('woff2'); }
  @font-face { font-family: 'Anton'; font-style: normal; font-weight: 400; font-display: swap; src: url('/fonts/anton/anton-latin-ext-wght-normal.woff2') format('woff2'); unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
  @font-face { font-family: 'Space Grotesk'; font-style: normal; font-weight: 300 700; font-display: swap; src: url('/fonts/space-grotesk/space-grotesk-latin-wght-normal.woff2') format('woff2'); }
  @font-face { font-family: 'Space Grotesk'; font-style: normal; font-weight: 300 700; font-display: swap; src: url('/fonts/space-grotesk/space-grotesk-latin-ext-wght-normal.woff2') format('woff2'); unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
  :root { --paper: 0 0% 96.1%; --ink: 0 0% 6.7%; --muted: 0 0% 33%; --track: ${track}; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { font-family: 'Space Grotesk', system-ui, sans-serif; margin: 0; min-height: 100vh; display: flex; flex-direction: column; background: hsl(var(--paper)); color: hsl(var(--ink)); }
  /* Same frame as every other page: the 1600 (--container-page) cap and the
     4/6/8 gutter that PageContainer applies in the SPA. Prose and artwork are
     capped separately so the measure stays readable at full width. */
  main { flex: 1; width: 100%; max-width: 100rem; margin: 0 auto; padding: 2rem 1rem; }
  @media (min-width: 640px) { main { padding: 3rem 1.5rem; } }
  @media (min-width: 768px) { main { padding: 3rem 2rem; } }
  .card { width: 100%; }
  .kicker { display: inline-block; background: hsl(var(--ink)); color: hsl(var(--paper)); font-family: 'Anton', 'Space Grotesk', sans-serif; font-size: 0.8125rem; padding: 0.25rem 0.5rem; }
  h1 { font-family: 'Anton', 'Space Grotesk', sans-serif; font-weight: 400; font-size: clamp(3.25rem, 9vw, 4.75rem); line-height: 0.95; margin: 1.5rem 0 0; }
  .lede { color: hsl(var(--muted)); font-size: 1.0625rem; line-height: 1.7; margin: 1.5rem 0 0; max-width: 48rem; }
  .panel { border: 3px solid hsl(var(--ink)); padding: 1.5rem; margin-top: 2.5rem; max-width: 56rem; }
  .panel svg { display: block; width: 100%; height: auto; }
  .stop { margin: 1rem 0 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5rem; }
  .stop-label { font-size: 0.8125rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: hsl(var(--muted)); }
  .stop-name { font-family: 'Anton', 'Space Grotesk', sans-serif; font-size: 2rem; line-height: 1.2; word-break: break-all; }
  .exits { margin-top: 2rem; display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .exits a { display: inline-flex; align-items: center; border: 2px solid hsl(var(--ink)); padding: 0.5rem 1rem; font-size: 0.9375rem; font-weight: 700; text-decoration: none; color: hsl(var(--ink)); }
  .exits a.primary { background: hsl(var(--ink)); color: hsl(var(--paper)); }
  footer { border-top: 3px solid hsl(var(--ink)); padding: 1rem; text-align: center; color: hsl(var(--muted)); font-size: 0.8125rem; }
</style>
</head>
<body>
<main><div class="card">
<div class="kicker">Service notice · 404</div>
<h1>${escapeAttr(kind.heading)}</h1>
<p class="lede">${escapeAttr(kind.body)}</p>
<div class="panel">
<svg viewBox="0 0 300 100" role="presentation" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
<path d="M 10 80 H 44 Q 60 80 71 69 L 101 39 Q 112 28 128 28 H 158" stroke="hsl(var(--track))" stroke-width="5"/>
<g stroke="hsl(var(--ink))" fill="hsl(var(--paper))">
<circle cx="34" cy="80" r="7" stroke-width="4"/>
<circle cx="158" cy="28" r="7" stroke-width="4"/>
<path d="M 186 28 H 244" stroke-width="4" stroke-dasharray="2 12" opacity="0.4" fill="none"/>
<g opacity="0.55">
<circle cx="266" cy="28" r="12" stroke-width="4"/>
<path d="M 259 21 L 273 35 M 273 21 L 259 35" stroke-width="4" fill="none"/>
</g>
</g>
</svg>
<p class="stop"><span class="stop-label">No stop</span><span class="stop-name">${escapeAttr(ghostStationLabel(pathname))}</span></p>
</div>
<div class="exits">
<a class="primary" href="${escapeAttr(kind.backHref)}">${escapeAttr(kind.backLabel)}</a>
<a href="/">Home</a>
</div>
</div></main>
<footer>Queer Guide</footer>
</body>
</html>`;
}
