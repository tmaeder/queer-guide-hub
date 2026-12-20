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

### 4. Homepage hero: preload and IP region hint

The hero photo depends on the visitor's region. After the JavaScript loaded,
the SPA made five lookups one after another before it could show it:
`/api/geo`, the country, the city, the city row and its gallery. Measured on a
throttled phone against a local edge, that chain ran from 4.4 s to 7.4 s.

`functions/_lib/homeHeroPreload.ts` runs the IP rung at the edge from
`request.cf` (the same data `/api/geo` returns), with the same two lookups, then
the SPA's own photo rules (`src/lib/images/cityPhotos.ts`, shared with
`useCityPhotos`). It adds two things to the homepage `<head>`:

- a preload for the first hero photo, with the hero's own srcset and sizes;
- `<meta name="qg-ip-region">`, the IP rung's answer, which
  `src/hooks/useIntentLocation.ts` uses instead of repeating the lookups
  (`src/lib/edgeRegionHint.ts`). Every rung above it (session pick, trip,
  profile) still wins.

Both come from cache only: a miss is computed after the response and serves the
next visitor from that location for 10 minutes, so the first byte never waits.
A homepage carrying the hint is sent `Cache-Control: private`, because it names
the visitor's city.

Same throttled run, three loads each:

|                       | before    | preload only | preload + hint |
| --------------------- | --------- | ------------ | -------------- |
| hero photo downloaded | 7.0–7.4 s | by 1.0 s     | by 1.0 s       |
| hero visible          | 7.4–7.6 s | 7.0–7.6 s    | 6.0–6.3 s      |

The preload alone moved nothing, because the photo was never the slow part; the
hint removes the country and city lookups. What now holds the hero is the route
waiting for the deferred English strings (`en-strings` finished at 5.2 s in
these runs) and then the city row and gallery reads.

Known misses: signed-in visitors whose saved city, trip or session pick differs
from their IP city get a preload for the wrong photo (the edge cannot see those
rungs). Lighthouse CI blocks `/api/geo` but not the edge, so its homepage runs
now get the hint and show the runner's IP city instead of the fallback.

### 5. `en-strings` requested with the HTML, at low priority

Lazy routes wait for `en-strings`, which was requested only once the startup
code ran (~4 s on a throttled phone), so the homepage route waited until it
arrived (5.2 s). The build now adds
`<link rel="modulepreload" href="/assets/js/en-strings-*.js" fetchpriority="low">`
to `index.html` (`scripts/vite/en-locale-split.ts`), so the download starts with
the HTML. `modulepreload` rather than `prefetch` because a module `import()` is
CORS-mode and would not reuse a plain prefetch.

Hero visible on the homepage, local edge, with and without the tag:

| connection                                          | without     | with        |
| --------------------------------------------------- | ----------- | ----------- |
| throttled phone (1.6 Mbps, 150 ms, CPU ×4), 4 loads | 6.03–6.27 s | 6.08–6.26 s |
| fast (20 Mbps, 40 ms, CPU ×4), 5 loads, median      | 2.32 s      | 2.07 s      |

On the slow connection it only moves time around: `en-strings` is now done by
2.9 s, but the startup chunks finish ~0.4 s later because they share the same
bandwidth. On a faster connection, where the cost was the round trip after
startup rather than the bytes, it saves ~0.25 s. First paint is unchanged.

### 6. Transit diagrams load per city

`CityNetwork` drew one city's diagram from a module holding all 566 cities
(`cityNetworkGeometry.ts`, 231 KB raw / 60 KB gzip). Every page that loaded the
component downloaded all of it, including pages that drew no diagram because
every city on them had a photo.

The build now splits the data into 64 chunks (`city-network-<n>`, 2–7 KB raw,
~1.5 KB gzip, about nine cities each; `scripts/vite/city-network-split.ts`).
`useCityNetwork(slug)` loads only the chunk holding that slug, once per page,
and only for cities that have a network (`cityNetworkSlugs.json`). Until the
chunk arrives `CityNetwork` holds an empty box of the same size, not the
template line. Buckets rather than one chunk per city: a loader for 566 chunks
would weigh about as much as the data the homepage needs.

Transit code downloaded per page, local edge (same diagrams drawn in each pair):

| page           | before                       | after                         |
| -------------- | ---------------------------- | ----------------------------- |
| `/`            | 236 KB raw (geometry 231 KB) | 15.5 KB raw (no geometry)     |
| `/city/berlin` | 236 KB raw                   | 15.5 KB raw (no geometry)     |
| `/cities`      | 236 KB raw                   | 157 KB raw (31 of 64 buckets) |

`scripts/check-bundle-shape.mjs` fails the build when any chunk holds more
than 30 cities, so a new reader of `CITY_NETWORKS` cannot bring the whole file
back. App code imports the frame and types from `cityNetworkFrame.ts`.

### 7. `trips` and `settings` trimmed from the startup strings

`trips` (30 KB) and `settings` (34 KB) were core namespaces because a startup
module named a few keys in each. The core list now takes dotted paths as well
as namespaces: it carries the ~2 KB of `trips` keys the trip bar, the
create/add-to-trip dialogs and the trip phase labels render, and no `settings`
key at all (the one startup module that names one, the quick exit, names a key
absent from `en.json` and renders its inline default). The rest of both
namespaces moved to `en-strings` and is deep-merged in when it arrives.

| chunk               | before          | after           |
| ------------------- | --------------- | --------------- |
| `en-core`           | 97 KB / 28 KB   | 37 KB / 11 KB   |
| startup (with core) | 622 KB / 164 KB | 564 KB / 148 KB |
| `en-strings`        | 231 KB / 64 KB  | 292 KB / 80 KB  |

(raw / Brotli). The startup budget in `check-bundle-shape.mjs` is lowered to
620 KB / 160 KB. The test that walks the startup graph now checks keys, not
namespaces: a literal key must be covered by a core entry or one of its
ancestors, a built key (`'trips.phase.' + x`) by an ancestor of its static
part.

### 8. On-demand dialogs and panels load when they open

Before the first render every visitor downloaded code reached through the
layout and the header that runs only after a click, or only for signed-in
members:

- the add-to-trip and create-trip dialogs (via `TripIntentResume`, mounted on
  every page, which opens one only when a stored intent resumes after sign-in);
- the search filter panel and its date-range calendar (`DayPicker`), via the
  header search bar;
- the audio player bar, now loaded with the first track;
- the message-key code, now loaded for signed-in members
  (`useShareMessageKeys`) and on sign-out (`useAuth`).

On sign-out the key code is retried once; if it still fails to load, the
sign-out stops with an error instead of leaving a shared computer's message
keys behind.

| before first render | before         | after          |
| ------------------- | -------------- | -------------- |
| all startup files   | 1,573 / 409 KB | 1,371 / 364 KB |
| `app-startup`       | 526 / 136 KB   | 466 / 123 KB   |

(raw / Brotli). `DayPicker` (13 KB Brotli) and a shared-utils chunk (19 KB) are
no longer on the startup path. The `trips` core strings shrank again to what
the trip bar, trip titles and phase labels use. The startup budget is now
560 KB / 145 KB, and `src/test/__tests__/startupLazyModules.test.ts` fails if
any of these modules is statically imported from startup again.

### 9. Icons: the startup code carries only the icons the shell draws

The icon renderer imported `iconDefs.ts`: all 292 icons with their design
metadata (names, groups, usage notes, colour and ink stroke pairs), so every
page downloaded every icon before its first render. The renderer needs one ink
path and one track colour per icon, plus the filled bands of `pride`.

The build now serves two slim tables (`scripts/vite/icon-split.ts`):
`icons-core`, the ~94 icons a startup module can draw
(`src/components/transit/startupIcons.ts`), and `icons-rest`, the others,
preloaded at low priority from the HTML. Lazy routes wait for `icons-rest`
as they do for `en-strings` (capped at 3 s), and an icon drawn before it
arrives fills in when it does (`iconRegistry.ts`). Map pins wait for it before
rasterizing, so an empty glyph is never cached.

| before first render     | before         | after          |
| ----------------------- | -------------- | -------------- |
| all startup files       | 1,371 / 364 KB | 1,306 / 344 KB |
| `app-startup`           | 466 / 123 KB   | 381 / 97 KB    |
| `icons-core` (new)      | —              | 21 / 6 KB      |
| `icons-rest` (deferred) | —              | 48 / 14 KB     |

(raw / Brotli). Checked in a browser against a production build with
`icons-rest` held back: the header and nav icons draw, the route waits, and no
icon on `/`, `/events`, `/venues`, `/map`, `/tags` or `/marketplace` is left
empty once it arrives. `startupIcons.test.ts` fails if a startup module draws
an icon missing from the list; `check-bundle-shape.mjs` fails if the full set
returns to the startup path, and the startup budget (now including
`icons-core`) is 480 KB / 125 KB.

## Not done, in order of expected value

1. **The route table** is 110 KB raw in startup; it likely carries per-route
   data that choosing a route does not need.
2. **The Supabase client** (48 KB Brotli) for signed-out visitors. Largest and
   riskiest: login state and startup data loading depend on it.

## How to re-measure

- Lighthouse CI runs after every deploy (`.github/workflows/lighthouse.yml`);
  reports are the `lighthouse-reports-mobile` / `-desktop` artifacts.
- Bundle contents: `BUNDLE_STATS=1 npx vite build` writes a treemap to
  `bundle-baselines/stats.html`.
- Startup budgets: `node scripts/check-bundle-shape.mjs` after a build.
