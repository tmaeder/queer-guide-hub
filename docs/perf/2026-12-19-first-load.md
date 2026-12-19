# First load — measurements and changes (2026-12-19)

Measured before changing anything. All numbers are from production
(https://queer.guide) unless marked "local".

## Where the time goes

Lighthouse mobile, from the Lighthouse CI run after the 14:00 UTC deploy
(`lighthouse-reports-mobile`, representative run per URL):

| Page                 | Score | FCP    | LCP    | LCP load delay | LCP render delay |
| -------------------- | ----- | ------ | ------ | -------------- | ---------------- |
| `/`                  | 51    | 6.2 s  | 13.5 s | 8.2 s          | 3.8 s            |
| `/venues`            | 48    | 9.4 s  | 14.4 s | 0              | 13.9 s           |
| `/events`            | 41    | 9.8 s  | 15.6 s | 0              | 15.1 s           |
| `/city/berlin`       | 39    | 13.3 s | 21.0 s | 8.6 s          | 11.5 s           |
| `/country/germany`   | 41    | 12.2 s | 20.3 s | 5.0 s          | 14.4 s           |
| `/venues/le-mistral` | 44    | 13.5 s | 21.9 s | 16.1 s         | 5.0 s            |
| `/tags/consent`      | 46    | 10.9 s | 13.5 s | 12.6 s         | 0.3 s            |

TTFB is 0.5 s on every row. Nearly all of the time is the JavaScript.

**Why the first paint waits for JavaScript.** The edge puts real page text into
`#root` (`<main data-prerendered>`), but `src/index.css` hides it
(`#root > [data-prerendered] { display: none }`) until React mounts. So FCP is
"the app's JavaScript has downloaded and run", not "the HTML arrived".

**What that JavaScript is.** A cold load of `/` requests 61 scripts, 776 KB
compressed (2.27 MB decoded); `/city/berlin` requests 148 scripts, ~1 MB. The
largest single file on every page was `app-startup` at 279 KB compressed, and
the largest thing inside it was `src/i18n/locales/en.json`: 418 KB raw, about
120 KB gzip by itself. Every page downloaded every English string on the site
before React could render the header.

Other large items on the first load of `/` and `/city/*`:

- `cityNetworkGeometry` — 231 KB raw / ~58 KB compressed: the transit diagrams
  of all ~300 cities, loaded to draw one. Already lazy (not blocking FCP), but
  it competes for bandwidth with the content the page is waiting for.
- `vendor` 68 KB, `supabase` 59 KB, `radix` 46 KB — needed.
- Entry CSS (~310 KB raw, ~45 KB compressed) is inlined into every HTML
  response (`scripts/vite/inline-entry-css.ts`), so it is re-downloaded on
  every navigation instead of being cached. Deliberate (a cached CSS URL was
  poisoned in the past); recorded here as a cost, not changed.

**Detail pages at the edge.** HTML is not edge-cached on purpose: each document
carries a fresh CSP nonce. But the detail data the edge renders into the head
and body was computed from Supabase on every request. Measured with `curl`, the
first request for a detail path took ~1.0 s to first byte and a repeat
~0.1 s; `/` and `/about` take ~0.1 s.

## Changes in this PR

### 1. Most of `en.json` is no longer in the startup JavaScript

`scripts/vite/en-locale-split.ts` splits `en.json` into:

- `en-core-*.js` — the namespaces the startup shell renders
  (`src/i18n/coreNamespaces.ts`, 19 of 101, ~100 KB raw), loaded in parallel
  with `app-startup` as before;
- `en-strings-*.js` — the rest, its own hashed chunk, requested once the
  startup code runs (not earlier: started from the first-paint entry it
  competed with the startup chunks for bandwidth and delayed first paint).

Lazy components (`lazyRetry` / `lazyOptional`) wait for `en-strings` before
they render, so a route never shows a raw key; the wait times out after 3 s so
a failed download cannot hold a page blank. Merging the strings does not
re-render mounted components (no `bindI18nStore`): nothing mounted needs them.
`src/i18n/__tests__/coreNamespaces.test.ts` walks the startup import graph and
fails when a startup module names a namespace that is not in the core list.

Measured on the production build (local):

|                                      | before | after          |
| ------------------------------------ | ------ | -------------- |
| startup chunks, raw                  | 842 KB | 622 KB         |
| startup chunks, Brotli               | 225 KB | 164 KB         |
| `en-strings` (lazy, waits for route) | —      | 231 KB / 64 KB |

The startup budget in `scripts/check-bundle-shape.mjs` now covers
`app-startup` and `en-core` together and is lowered to 680 KB raw / 180 KB
Brotli (from 860 / 230). It also fails if `en-strings` becomes statically
reachable from the entry.

Effect, measured locally with Lighthouse mobile and real (devtools) throttling
against `vite preview`, three runs each, medians:

| page           | FCP before | FCP after | LCP before | LCP after |
| -------------- | ---------- | --------- | ---------- | --------- |
| `/`            | 6.67 s     | 6.35 s    | 11.66 s    | 11.54 s   |
| `/city/berlin` | 6.78 s     | 6.55 s    | 20.09 s    | 20.17 s   |

So: about 0.2–0.3 s earlier first paint, LCP unchanged. LCP is bound by data
fetching and image discovery (see "Not done" below), not by this chunk. TBT was
too noisy on this machine to compare (the same build varied by 2x between
runs). Local `vite preview` has no edge middleware, so these runs have no
prerendered body and no hero preload; compare them with each other, not with
the production table above.

### 2. Detail data is shared through the edge cache

`functions/_lib/detailCache.ts` caches what `resolveDetailRoute` returns
(meta, body, JSON-LD, preloads) in the Cloudflare Cache API for 5 minutes,
keyed by path, locale and build id. The document is still built per request
with a new nonce. Signed-in and signed-out visitors are not distinguished
because the cached value never depended on the visitor: `resolveDetailRoute`
does not see the request, its cookies or its Authorization header. Only found
rows are cached (a `null` can also mean Supabase failed).

Cost: an edit, unpublish or safety-gate change reaches the edge-rendered head
and body up to 5 minutes later. People see the SPA, which reads live data; the
lag is in the crawler and link-preview copy.

### 3. Text-first paint

The edge-rendered body used to be hidden until React mounted (#5442, because it
painted as bare unstyled text). Now its `<h1>` and first paragraph are shown,
styled with the site's own tokens, under a placeholder for the header island;
the crawler link lists stay hidden. `src/utils/edgePreview.ts` moves that
element out of `#root` before React renders and removes it once the route has
drawn its own `<h1>` (or after 6 s, or on the first click, key or scroll), so
there is no blank screen between the two. It is fixed-position, so showing and
removing it moves nothing (CLS was identical with and without it). Only bodies
with an `<article><h1>` qualify, so the gated-page stub ("only available to
signed-in members"), which the edge also serves to members, never shows.

Lighthouse mobile, devtools throttling, local `wrangler pages dev` with the edge
middleware against production Supabase, three runs each, medians:

| page           | FCP before | FCP after |
| -------------- | ---------- | --------- |
| `/`            | 6.63 s     | 1.07 s    |
| `/events`      | 6.50 s¹    | 1.07 s    |
| `/city/berlin` | 6.46 s     | 3.44 s    |

¹ Median of two runs: the third "before" run of `/events` was taken after the
"after" build had replaced it, and is discarded.

`/city/berlin` is slower because its first byte waited on Supabase from the
local edge; on production the detail cache above removes most of that.

Two caveats when reading Lighthouse after this ships:

- **TBT goes up, and that is the metric's window, not more work.** Total
  Blocking Time counts long tasks between FCP and interactive. FCP moved ~5 s
  earlier, so the same JavaScript start-up now falls inside the window
  (`/`: ~300 ms → ~1.6 s in these runs).
- **LCP changes element.** On `/` the LCP element became the app's hero text
  (5.6–6.0 s) instead of the hero photo (11.4–12.9 s). Do not read that as the
  photo loading faster; it does not (see below).

The swap is visible: the preview heading is the crawler's (e.g. "Queer Guide —
LGBTQ+ travel guide, venues and events"), not always the app's ("Find queer
places and events"), and the app's layout differs per page. A deliberate
choice; if it reads badly, aligning the edge `<h1>` text with the app's is a
per-route change in `functions/_lib/routeBody.ts` / `detail.ts`.

## Not done, in order of expected value

1. **Home hero preload.** `/` loses 8.2 s to LCP load delay: the hero photo is
   chosen client-side from the visitor's region, so nothing can request it
   until the JavaScript has run. `functions/_lib/venuesHeroPreload.ts` solved
   the same problem for `/venues` by letting the edge make the choice.
2. **Per-city transit geometry.** Load one city's diagram, not all ~300.
3. **Fewer startup namespaces.** `trips` (30 KB) and `settings` (34 KB) are in
   the core for a handful of keys each.

## How to re-measure

- Lighthouse CI runs after every deploy (`.github/workflows/lighthouse.yml`);
  reports are the `lighthouse-reports-mobile` / `-desktop` artifacts.
- Bundle contents: `BUNDLE_STATS=1 npx vite build` writes a treemap to
  `bundle-baselines/stats.html`.
- Startup budgets: `node scripts/check-bundle-shape.mjs` after a build.
