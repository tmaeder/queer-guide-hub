// Service Worker for Queer Guide — optimized for Cloudflare Pages
// v12: also synthesise a 404 when the *network* returns HTML for a
// hashed-asset URL (CF Pages SPA-fallback issue when chunk hash no longer
// exists). Previously we only refused to cache the bad response but
// still returned it to the page, which then threw "Failed to load module
// script: text/html" and blanked the entire app for any returning user
// whose cached HTML still referenced a deleted chunk hash. Now the
// browser gets a real 404 and Vite/Rollup's preload-helper retry path
// can kick in (or at minimum the user sees a sensible error rather than
// a blank screen). Paired with /assets/* 404 rule in public/_redirects
// so the CF edge also stops returning the SPA fallback for missing
// asset paths.
// v13: SELF-HEAL the unpurgeable-stale-document fault. v12 stopped the page
// being *poisoned* but still left it blank: every module 404s, so no page JS
// survives to recover, and the stale shell predates the inline `?__fresh=`
// guard (verified on prod 2026-08-04 — /venues served a 60h-old document,
// `__fresh` absent, #root empty, 48 stale-chunk 404s). The document itself is
// unreachable by purge (purge_everything re-confirmed ineffective) and is
// per-colo, so it cannot be fixed from the origin.
//
// A service worker can call WindowClient.navigate() with NO page JS running,
// and a cache-busting query reaches the correct build (proven: bare /venues
// served the dead chunk while /venues?cb=… served the current one). So when we
// detect the stale-chunk condition we re-navigate the client once.
// v15: activate upgrades immediately. Requiring a toast click left existing
// clients on an old React Router indefinitely, so newly shipped routes could
// render the old app's 404 even while the origin already served the new page.
// v16: recover a poisoned CDN key as well as a poisoned browser cache.
const STATIC_CACHE = 'static-v16';
const DYNAMIC_CACHE = 'dynamic-v16';
const DYNAMIC_CACHE_LIMIT = 50;

// Clients we have already re-navigated. Loop safety is layered: this Set, the
// `__fresh` marker already in the URL, and same-origin-only. All three must
// hold before we navigate, because an unguarded SW reload loop is far worse
// than the blank page it is trying to fix.
const healedClients = new Set();

async function healStaleDocument() {
  try {
    const clients = await self.clients.matchAll({ type: 'window' });
    await Promise.all(clients.map(async (client) => {
      if (healedClients.has(client.id)) return;
      let url;
      try { url = new URL(client.url); } catch { return; }
      if (url.origin !== location.origin) return;
      // Already cache-busted → the fresh copy is ALSO broken. Re-navigating
      // would loop forever; leave it so the real error stays visible.
      if (url.searchParams.has('__fresh')) return;
      healedClients.add(client.id);
      url.searchParams.set('__fresh', Date.now().toString(36));
      if (typeof client.navigate === 'function') await client.navigate(url.toString());
    }));
  } catch {
    // Never let self-heal break asset serving.
  }
}

// Map asset file extensions to the response content-types we'll accept
// when caching or serving from cache. If the response doesn't match
// (e.g. text/html because CF Pages served the SPA fallback for a chunk
// that no longer exists), we MUST NOT cache it and MUST NOT serve it —
// otherwise the browser rejects it with "Expected JavaScript module but
// got text/html" and the whole app fails to boot.
const EXT_CONTENT_TYPES = {
  js:    ['application/javascript', 'text/javascript', 'application/ecmascript'],
  mjs:   ['application/javascript', 'text/javascript'],
  css:   ['text/css'],
  woff:  ['font/woff', 'application/font-woff'],
  woff2: ['font/woff2', 'application/font-woff2'],
  json:  ['application/json'],
};

function expectedTypesForUrl(pathname) {
  const m = pathname.match(/\.([a-z0-9]+)$/i);
  if (!m) return null;
  return EXT_CONTENT_TYPES[m[1].toLowerCase()] || null;
}

// True if the response's Content-Type matches what we expect for the URL.
// Returns true (permissive) for files we don't have a strict rule for
// (e.g. images) — only the strict whitelist above is enforced.
function isResponseValidForUrl(response, pathname) {
  const expected = expectedTypesForUrl(pathname);
  if (!expected) return true;
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  return expected.some((t) => ct.includes(t));
}

// A reload bypasses the browser cache, not a poisoned Cloudflare edge key.
// Probe a separate cache key at most once for a hashed same-origin module or
// stylesheet, only after the normal request and browser-cache retry failed.
async function recoverEdgeAsset(request, url) {
  if (url.origin !== location.origin || request.method !== 'GET' ||
      !/^\/assets\/(?:js|css)\/[A-Za-z0-9._-]+\.(?:js|css)$/.test(url.pathname) ||
      url.searchParams.has('__asset_recover')) return null;
  const freshUrl = new URL(url.toString());
  freshUrl.searchParams.set('__asset_recover', Date.now().toString(36));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const fresh = await fetch(new Request(freshUrl.toString(), {
      headers: request.headers,
      mode: request.mode,
      credentials: request.credentials,
      integrity: request.integrity,
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    }));
    return fresh.status === 200 && isResponseValidForUrl(fresh, url.pathname) ? fresh : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Cache name prefix used by Today-mode for account-scoped offline snapshots.
// Populated from the page via the Cache API directly (see offlineTripPack.ts).
// Kept distinct from STATIC/DYNAMIC so activate-cleanup doesn't wipe it.
const TRIP_SNAPSHOT_PREFIX = 'trip-snapshot-';
const TRIP_SHELL_CACHE = 'trip-offline-shell-v1';

// Detect if running on a .onion domain (Tor hidden service)
const IS_ONION = self.location.hostname.endsWith('.onion');

// Optional precache entries can redirect or disappear without blocking installation.
const OPTIONAL_PRECACHE_ASSETS = [
  '/offline.html',
  '/manifest.json',
  '/venues',
  '/events',
  '/resources',
  '/help',
  '/map',
];

const CACHE_STRATEGIES = {
  static: /\.(js|css|woff2?|png|jpg|jpeg|webp|avif|svg|ico)$/,
  images: /\.(png|jpg|jpeg|webp|avif|gif|svg)$/
};

// Shared reports and authenticated APIs must never survive in an offline cache.
function isPrivateRedirectPath(pathname) {
  return pathname.startsWith('/api/redirects/') ||
    pathname.startsWith('/share/redirect-report/');
}

async function purgePrivateRedirectCaches() {
  for (const name of [STATIC_CACHE, DYNAMIC_CACHE]) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    await Promise.all(keys.filter(key => {
      const url = new URL(key.url);
      return url.origin === location.origin && isPrivateRedirectPath(url.pathname);
    }).map(key => cache.delete(key)));
  }
}

// Enable navigation preload if supported
async function enableNavigationPreload() {
  if (self.registration.navigationPreload) {
    await self.registration.navigationPreload.enable();
  }
}

// Trim dynamic cache to size limit (LRU: delete oldest entries first)
async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await Promise.all(
      keys.slice(0, keys.length - maxItems).map(key => cache.delete(key))
    );
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(async cache => {
        // Pages serves the public app shell at /. /index.html is not a
        // dependable public URL on the deployed site.
        await cache.add('/');
        await Promise.allSettled(OPTIONAL_PRECACHE_ASSETS.map(asset => cache.add(asset)));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      // Clean old caches — preserve current STATIC/DYNAMIC and any
      // trip-snapshot-* cache (those belong to Today-mode and have their
      // own TTL managed from the app).
      caches.keys().then(cacheNames =>
        Promise.all(
          cacheNames
            .filter(name =>
              name !== STATIC_CACHE &&
              name !== DYNAMIC_CACHE &&
              name !== TRIP_SHELL_CACHE &&
              !name.startsWith(TRIP_SNAPSHOT_PREFIX)
            )
            .map(name => caches.delete(name))
        )
      ),
      // Remove entries stored by earlier workers before the network-only rule.
      purgePrivateRedirectCaches(),
      // Enable navigation preload
      enableNavigationPreload(),
      // Take control of all clients
      self.clients.claim()
    ])
  );
});

// Allow the app to trigger activation of a waiting SW
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Web Share Target (manifest.json share_target, POST multipart). Shared files
// are parked in SHARE_TARGET_CACHE and picked up by /submit/scan?shared=files
// (src/lib/sharedFiles.ts reads the same cache name). Text/link-only shares
// go to the GET /share-target page, which routes links to the scanner.
const SHARE_TARGET_CACHE = 'share-target-files';

async function handleShareTarget(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return Response.redirect('/share-target', 303);
  }
  const files = form.getAll('files').filter(f => f && typeof f !== 'string' && f.size > 0);
  if (files.length > 0) {
    await caches.delete(SHARE_TARGET_CACHE);
    const cache = await caches.open(SHARE_TARGET_CACHE);
    await Promise.all(files.slice(0, 10).map((file, i) =>
      cache.put(`/__shared/${i}`, new Response(file, {
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name || `shared-${i}`),
        },
      }))
    ));
    return Response.redirect('/submit/scan?shared=files', 303);
  }
  const params = new URLSearchParams();
  for (const key of ['title', 'text', 'url']) {
    const value = form.get(key);
    if (typeof value === 'string' && value) params.set(key, value);
  }
  return Response.redirect(`/share-target?${params}`, 303);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method === 'POST' && url.origin === location.origin && url.pathname === '/share-target') {
    event.respondWith(handleShareTarget(request));
    return;
  }

  if (request.method !== 'GET') return;

  // Skip external domains — don't cache Supabase API responses (auth data)
  // On .onion domains, block ALL external fetches to prevent Tor circuit leaks
  if (url.origin !== location.origin) {
    if (IS_ONION) {
      event.respondWith(new Response('', { status: 503, statusText: 'Blocked on onion' }));
    }
    return;
  }

  // Let the browser honor no-store and live authorization/revocation checks.
  if (isPrivateRedirectPath(url.pathname)) return;

  // Navigation requests (HTML pages) — Network First with offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          // Use navigation preload response if available
          const preloadResponse = event.preloadResponse && await event.preloadResponse;
          if (preloadResponse) return preloadResponse;

          const networkResponse = await fetch(request);
          if (networkResponse.status === 200) {
            const cache = await caches.open(DYNAMIC_CACHE);
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          // Network failed — try cache, then offline fallback
          const cached = await caches.match(request);
          if (cached) return cached;
          // The generic shell contains no trip data. Today checks the signed-in
          // account and loads its local snapshot after the shell starts.
          const todayPath = /^\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?trips\/[0-9a-f-]{36}(?:\/today)?$/i;
          if (todayPath.test(url.pathname) &&
              (url.searchParams.get('view') === 'today' || url.pathname.endsWith('/today'))) {
            const offlineShell = await caches.open(TRIP_SHELL_CACHE);
            const shell = await offlineShell.match('/');
            if (shell) return shell;
          }
          const offlinePage = await caches.match('/offline.html');
          return offlinePage || new Response('Offline', { status: 503 });
        }
      })()
    );
    return;
  }

  // Locale files — Network First. Their URLs carry no hash, so cache-first
  // served the first copy a browser ever saw for good: translations shipped
  // after that never reached returning visitors (measured 2026-11-29: a
  // cached de.json with none of the knowledge-page strings, while the server
  // had them all). The HTTP cache (max-age 300) still spares a fetch per page;
  // the stored copy is only the offline fallback.
  if (/^\/locales\/[a-z-]+\.json$/i.test(url.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          if (fresh.status === 200 && isResponseValidForUrl(fresh, url.pathname)) {
            const cache = await caches.open(STATIC_CACHE);
            await cache.put(request, fresh.clone()).catch(() => {});
            return fresh;
          }
          const cached = await caches.match(request);
          return cached || fresh;
        } catch {
          const cached = await caches.match(request);
          if (cached) return cached;
          const offlineShell = await caches.open(TRIP_SHELL_CACHE);
          const packed = await offlineShell.match(request, { ignoreVary: true });
          return packed || new Response('Offline', { status: 503 });
        }
      })(),
    );
    return;
  }

  // Static assets (JS, CSS, fonts, images) — Cache First, but only cache
  // and serve responses whose Content-Type matches the requested file's
  // extension. This guards against the failure mode where a stale
  // index.html requests a hashed chunk that no longer exists; CF Pages
  // SPA-fallback serves index.html (200 text/html), and a naive cache
  // would store that and serve it forever, blanking the entire app.
  if (CACHE_STRATEGIES.static.test(url.pathname)) {
    event.respondWith(
      (async () => {
        let cached = await caches.match(request);
        if (!cached && (/^\/(?:assets|fonts|locales)\//).test(url.pathname)) {
          // The pack contains public same-origin files. A warm-up fetch and a
          // crossorigin module or font request can have different Origin headers.
          const offlineShell = await caches.open(TRIP_SHELL_CACHE);
          cached = await offlineShell.match(request, { ignoreVary: true });
        }
        if (cached && isResponseValidForUrl(cached, url.pathname)) {
          return cached;
        }
        // Cache was poisoned in a previous SW version: drop the entry so
        // we don't keep serving HTML for a .js URL.
        if (cached) {
          const staticCache = await caches.open(STATIC_CACHE);
          const dynamicCache = await caches.open(DYNAMIC_CACHE);
          await Promise.all([staticCache.delete(request), dynamicCache.delete(request)]);
        }

        try {
          let networkResponse = await fetch(request);
          // v14: a wrong-type 200 or an error status here is, more often than
          // not, the browser HTTP cache replaying a POISONED entry from a
          // deploy window — public/_headers stamps /assets/* (and /fonts/*)
          // immutable for a year, and Pages answers a missing chunk with the
          // SPA shell (200 text/html) or, mid-deploy, a 404; the browser
          // caches either failure under the asset URL. `fetch(request)` above
          // reads through that cache, so the poison replays forever (measured
          // on a real user's Chrome 2026-08-08: 8 chunks pinned at 404).
          // Retrying with cache:'reload' bypasses AND rewrites the entry,
          // healing the client transparently before the page sees a failure.
          // Guarded so a request that is already cache-bypassing (the boot
          // guard's own heal fetches) is never retried, and scoped to the
          // hashed/immutable trees where the poison class exists.
          // Scoped to the poison shapes (wrong-MIME 200, 404, 5xx): a stale
          // document referencing ~48 dead chunks would otherwise double every
          // fetch, and 4xx auth/quota statuses never heal via cache bypass.
          const suspect =
            (networkResponse.status === 200 &&
              !isResponseValidForUrl(networkResponse, url.pathname)) ||
            networkResponse.status === 404 ||
            networkResponse.status >= 500;
          const immutableTree =
            url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/');
          if (suspect && immutableTree && request.cache !== 'reload') {
            try {
              const fresh = await fetch(new Request(request, { cache: 'reload' }));
              if (fresh.status === 200 && isResponseValidForUrl(fresh, url.pathname)) {
                networkResponse = fresh;
              } else if (fresh.status === 404 ||
                         (fresh.status === 200 && !isResponseValidForUrl(fresh, url.pathname))) {
                // Still poisoned after bypassing the browser cache. A separate
                // edge key may serve the real current chunk. Never retry auth,
                // quota or other failures via a query string.
                const edgeFresh = await recoverEdgeAsset(request, url);
                if (edgeFresh) networkResponse = edgeFresh;
              }
            } catch {
              // Bypass fetch failed — keep the original response.
            }
          }
          if (networkResponse.status === 200) {
            if (isResponseValidForUrl(networkResponse, url.pathname)) {
              const cache = await caches.open(STATIC_CACHE);
              await cache.put(request, networkResponse.clone()).catch(() => {});
              return networkResponse;
            }
            // v12: CF Pages returned HTML for a JS/CSS/font URL — almost
            // certainly the SPA-fallback firing because the chunk hash
            // no longer exists. Returning that HTML poisons the page
            // ("Failed to load module script: text/html"). Synthesise a
            // 404 instead so the browser surfaces a real missing-asset
            // error and any retry/error-boundary logic can recover.
            // v13: this is the ONLY reliable signal that the document itself
            // is a stale shell — the navigation response looked fine (200
            // text/html with a valid nonce and route-correct <title>), so
            // nothing earlier could have caught it. Re-navigate past the
            // poisoned cache entry. Fire-and-forget: the 404 must still be
            // returned so the browser surfaces a real missing-asset error if
            // the heal does not apply (e.g. an uncontrolled client).
            healStaleDocument();
            return new Response('', {
              status: 404,
              statusText: 'Asset not found (stale chunk hash)',
              headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
            });
          }
          return networkResponse;
        } catch {
          // Offline fallback for images
          if (request.destination === 'image') {
            return new Response(
              '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#1a1a2e"/><text x="50%" y="50%" text-anchor="middle" dy=".3em" fill="#6b7280" font-family="system-ui" font-size="14">Offline</text></svg>',
              { headers: { 'Content-Type': 'image/svg+xml' } }
            );
          }
          return new Response('', { status: 503 });
        }
      })()
    );
    return;
  }

  // All other same-origin requests — Network First with cache fallback
  event.respondWith(
    (async () => {
      try {
        const networkResponse = await fetch(request);
        if (networkResponse.status === 200) {
          const cache = await caches.open(DYNAMIC_CACHE);
          cache.put(request, networkResponse.clone());
          trimCache(DYNAMIC_CACHE, DYNAMIC_CACHE_LIMIT);
        }
        return networkResponse;
      } catch {
        const cached = await caches.match(request);
        return cached || new Response('', { status: 503 });
      }
    })()
  );
});

// Handle push notifications
self.addEventListener('push', event => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { body: event.data.text() };
  }

  // Texts that come in several languages follow the device's language.
  const text = payload.text?.[(self.navigator.language || 'en').slice(0, 2).toLowerCase()] || payload;

  const options = {
    body: text.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-96.png',
    vibrate: [100, 50, 100],
    // push-dispatcher sends { title, body, url, tag } flat; the tag collapses
    // repeat pushes for one conversation/reservation into one notification.
    tag: payload.tag,
    renotify: !!payload.tag,
    requireInteraction: !!payload.urgent,
    data: { ...(payload.data || {}), url: payload.url || payload.data?.url || '/' },
    actions: payload.actions || []
  };

  event.waitUntil(
    self.registration.showNotification(text.title || 'Queer Guide', options)
  );
});

// Handle notification clicks
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(clients => {
        const existing = clients.find(c => c.url.includes(targetUrl));
        if (existing) return existing.focus();
        return self.clients.openWindow(targetUrl);
      })
  );
});
