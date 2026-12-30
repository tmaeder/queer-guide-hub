#!/usr/bin/env node
/**
 * Bundle-shape assertion: prevent admin-only or heavyweight code from
 * leaking into the public-route bundle.
 *
 * Run via `npm run build:check`. CI fails if:
 *   - any chunk whose name starts with a key in PUBLIC_ROUTE_LIMITS
 *     exceeds its KB limit, or
 *   - any `index-*` chunk (the main app shell) contains a string from
 *     FORBIDDEN_IN_PUBLIC.
 *
 * Update the limits intentionally — bumping them silently defeats the check.
 */

import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

// Optional output directory lets local comparisons use isolated builds.
const buildDir = process.argv[2] || 'dist';
const dist = join(buildDir, 'assets/js');
const files = readdirSync(dist);

const PUBLIC_ROUTE_LIMITS = {
  // chunk-name-prefix: max KB. Set ~10–20% above current size so a single
  // bad import surfaces but normal growth doesn't.
  index: 1500,
  maplibre: 1200,
  // React browser core + scheduler. The map-only server renderer now has its
  // own react-server chunk, forbidden in the entry closure below. Keep the
  // existing cap while the closure guard enforces that separation.
  vendor: 420,
  router: 80,
  exceljs: 1100,
  tiptap: 700,
  mui: 550,
  pdfjs: 500,
  mammoth: 600,
  // After PR replacing `import * as Icons from 'lucide-react'` with an
  // explicit icon registry, the lucide chunk dropped from ~606 KB raw to
  // ~72 KB raw, and the cap was set at 100 — then ~40% of headroom.
  //
  // That headroom is gone and it was not our imports. Measured on one tree,
  // same source, only the dependency moved: lucide-react 1.34.0 builds a
  // 97.8 KB chunk and 1.42.0 builds 112.8 KB. So `main` was already sitting
  // 2% under the cap while the comment above claimed 40%, and the npm-group
  // bump is what crossed it.
  //
  // Raised to 130 (~15% over 112.8) rather than pinned back, because the
  // thing this guard exists to catch is the wildcard import at ~606 KB, and
  // 130 still fails that by 4.6x. Re-measure before raising it again: a cap
  // that only ever moves up stops being a guard.
  lucide: 130,
};

// Strings that must never appear in the eagerly-loaded `index-*` chunks.
// xyflow must never be in the entry shell — it ships only in its own
// route-level lazy chunk (admin pipeline builder + the public
// /explore/connections explorer). PipelineBuilder itself stays admin-only;
// if either leaks here, an import-path regression is dragging the flow
// canvas into every page load.
const FORBIDDEN_IN_PUBLIC = ['xyflow', 'PipelineBuilder', 'WorkflowDashboard'];

let failed = false;

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const sizeKb = statSync(join(dist, f)).size / 1024;
  for (const [prefix, limit] of Object.entries(PUBLIC_ROUTE_LIMITS)) {
    if (f.startsWith(prefix + '-') && sizeKb > limit) {
      console.error(
        `::error::Chunk ${f} (${sizeKb.toFixed(0)}KB) exceeds limit ${limit}KB for prefix "${prefix}"`,
      );
      failed = true;
    }
  }
}

// The entry is the module script dist/index.html loads. Matching every
// `index-*.js` file is not enough: dependencies ship their own lazy chunks
// named index-* (RealtimeKit's UI kit does), which are never on first paint.
const indexChunks = [
  ...readFileSync('dist/index.html', 'utf8').matchAll(
    /<script\b[^>]*type="module"[^>]*src="\/assets\/js\/([\w.-]+\.js)"/g,
  ),
].map((m) => m[1]);
if (indexChunks.length === 0) {
  console.error('::error::No module entry script found in dist/index.html');
  process.exit(1);
}
for (const f of indexChunks) {
  // Strip asset-URL references first: the entry legitimately holds the lazy
  // dependency map ("assets/css/xyflow-*.css" etc.) for route-level dynamic
  // imports. Those strings are metadata, not code — actual code leakage is
  // still caught here (module source mentions) and by the closure walk below.
  const contents = readFileSync(join(dist, f), 'utf8').replace(/assets\/(?:js|css)\/[\w.-]+/g, '');
  for (const banned of FORBIDDEN_IN_PUBLIC) {
    if (contents.includes(banned)) {
      console.error(`::error::Public chunk ${f} contains forbidden string "${banned}"`);
      failed = true;
    }
  }
}

// ── Entry static-import closure ─────────────────────────────────────────
// Walk the STATIC import edges (import ... from "./chunk-hash.js") from the
// entry chunk(s). Everything in this closure is fetched by every page load —
// modulePreload filtering does NOT help here, these are real ESM imports.
// Heavy route-only chunks must never become reachable (the clsx-in-recharts
// homing bug made entry → utils → recharts → graph + tiptap; see
// docs/perf/recharts-cross-route-leak.md).
const HEAVY_UNREACHABLE =
  /^(recharts|tiptap|graph|exceljs|pdfjs|mammoth|maplibre|xyflow|dnd-kit|framer-motion|sentry|react-server)-/;

const importRe = /from\s*"\.\/([A-Za-z0-9._-]+\.js)"|import\s*"\.\/([A-Za-z0-9._-]+\.js)"/g;
function staticClosure(initialFiles) {
  const visited = new Set();
  const pending = [...initialFiles];
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    const contents = readFileSync(join(dist, file), 'utf8');
    for (const match of contents.matchAll(importRe)) {
      const dependency = match[1] || match[2];
      if (dependency && !visited.has(dependency)) pending.push(dependency);
    }
  }
  return visited;
}

// Keep the early document enhancement entry small. A chunking group that
// accidentally captures its shared cache healer can eagerly import the whole
// app while still passing the full-startup byte budget below.
const paintClosure = staticClosure(indexChunks);
const paintKb = [...paintClosure].reduce(
  (total, file) => total + statSync(join(dist, file)).size / 1024,
  0,
);
if (paintKb > 24) {
  console.error(`::error::First-paint entry closure (${paintKb.toFixed(0)}KB) exceeds 24KB`);
  failed = true;
}

// Web Vitals is dynamically imported at boot, so it has the same performance
// budget as the static shell. Shared web-vitals helpers once landed in Sentry,
// bypassing the consent-gated SDK loader through this startup import.
// The application bootstrap is imported just after the public document paints;
// retain the startup budget even though its graph no longer blocks that paint.
const closure = staticClosure([
  ...indexChunks,
  ...files.filter((file) => /^(?:webVitals|app-bootstrap)-.*\.js$/.test(file)),
]);

let closureKb = 0;
let closureGzipKb = 0;
for (const f of closure) {
  try {
    closureKb += statSync(join(dist, f)).size / 1024;
    closureGzipKb += gzipSync(readFileSync(join(dist, f))).length / 1024;
  } catch {
    /* removed between listing and stat — ignore */
  }
  if (HEAVY_UNREACHABLE.test(f)) {
    console.error(
      `::error::Heavy route-only chunk ${f} is statically reachable from the entry — every page fetches it. A shared module is being homed in a heavy chunk again (see docs/perf/recharts-cross-route-leak.md).`,
    );
    failed = true;
  }
}

// Raw-size budget for the whole entry closure (everything every page fetches).
// Baseline 2026-07-11: ~2.1 MB raw after the clsx re-homing fix. Headroom for
// normal growth; a jump past this means a heavy import leaked into the shell.
const ENTRY_CLOSURE_LIMIT_KB = 2000;
if (closureKb > ENTRY_CLOSURE_LIMIT_KB) {
  console.error(
    `::error::Entry static-import closure is ${closureKb.toFixed(0)}KB raw (limit ${ENTRY_CLOSURE_LIMIT_KB}KB). Something heavy joined the every-page graph.`,
  );
  failed = true;
}

// Measured after moving homepage geometry and closed menus off common startup:
// ~739KB raw / 198KB Brotli. Guard transfer cost as well as parsed code size.
// Raw raised 800 -> 840KB on 2026-12-12: the chunk then inlined all of
// src/i18n/locales/en.json (until 2026-12-19, below), so translating hardcoded
// UI strings grows it (809KB / 216KB Brotli after the profile pages moved onto
// t()). That is string data, not code; the Brotli budget, which is what the
// visitor downloads, is unchanged.
// Raised 840 -> 860KB on 2026-12-16 for the same reason: the cruise owner
// strings (ownership.cruises.*) took the chunk to 841KB raw while Brotli stayed
// at 225KB of its 230KB. The Brotli budget is unchanged again.
// Lowered 860 -> 680KB raw and 230 -> 180KB Brotli on 2026-12-19: en.json is
// no longer inlined whole. The namespaces the startup shell renders
// (src/i18n/coreNamespaces.ts) are the `en-core` chunk, loaded in parallel with
// app-startup, so the budget is for the two together; the rest of en.json is
// the lazily fetched `en-strings` chunk (scripts/vite/en-locale-split.ts).
// Measured after the split: 622KB raw / 164KB Brotli (app-startup 525/136 +
// en-core 97/28). English UI copy outside a core namespace now lands in
// en-strings and does not count here.
// Lowered 680 -> 620KB raw and 180 -> 160KB Brotli the same day: `trips` and
// `settings` left the core except for the ~2KB of `trips` keys startup modules
// render (src/i18n/coreNamespaces.ts). Measured: 564KB raw / 148KB Brotli
// (app-startup 526/136 + en-core 37/11).
// Lowered 620 -> 560KB raw and 160 -> 145KB Brotli later that day: the
// trip-intent dialogs, the search filter panel (and its date picker), the
// audio player bar and the message-key code now load on demand
// (src/test/__tests__/startupLazyModules.test.ts). Measured: 502KB raw /
// 134KB Brotli (app-startup 466/123 + en-core 36/11).
// Lowered 560 -> 480KB raw and 145 -> 125KB Brotli the same day, and now
// covering `icons-core` too: the renderer draws from slim icon tables instead
// of the full iconDefs.ts set (scripts/vite/icon-split.ts). Measured: 437KB
// raw / 114KB Brotli (app-startup 381/97 + en-core 36/11 + icons-core 21/6).
const STARTUP_RAW_KB = 480;
const STARTUP_BROTLI_KB = 125;
{
  const startupFiles = files.filter((name) =>
    /^(?:app-startup|en-core|icons-core)-.*\.js$/.test(name),
  );
  if (!startupFiles.some((name) => name.startsWith('app-startup-'))) {
    console.error('::error::No app-startup chunk found — the startup budget checked nothing');
    failed = true;
  }
  let raw = 0;
  let compressed = 0;
  for (const file of startupFiles) {
    const source = readFileSync(join(dist, file));
    raw += source.length;
    compressed += brotliCompressSync(source).length;
  }
  if (raw > STARTUP_RAW_KB * 1024 || compressed > STARTUP_BROTLI_KB * 1024) {
    console.error(
      `::error::Startup chunks (${startupFiles.join(', ')}) exceed ${STARTUP_RAW_KB}KB raw / ${STARTUP_BROTLI_KB}KB Brotli (${Math.round(raw / 1024)}KB / ${Math.round(compressed / 1024)}KB)`,
    );
    failed = true;
  }
}

// The deferred English strings must stay deferred. If a startup module imports
// them statically, every page downloads them before first render again.
{
  const deferred = files.filter((name) => /^en-strings-.*\.js$/.test(name));
  if (deferred.length !== 1) {
    console.error(
      `::error::Expected exactly one en-strings chunk, found ${deferred.length} (scripts/vite/en-locale-split.ts)`,
    );
    failed = true;
  }
  for (const file of deferred) {
    if (closure.has(file)) {
      console.error(
        `::error::${file} is statically reachable from the entry — it must load lazily`,
      );
      failed = true;
    }
  }
}

// The icon set's design data (iconDefs.ts: names, groups, usage notes, colour
// stroke pairs for 292 icons) must not be in the startup code. The renderer
// draws from the slim tables of scripts/vite/icon-split.ts: `icons-core` with
// the startup icons, `icons-rest` deferred. Every icon in iconDefs.ts carries a
// `use` note, so a startup chunk with dozens of them holds the full set again.
{
  const rest = files.filter((name) => /^icons-rest-.*\.js$/.test(name));
  if (rest.length !== 1) {
    console.error(
      `::error::Expected exactly one icons-rest chunk, found ${rest.length} (scripts/vite/icon-split.ts)`,
    );
    failed = true;
  }
  for (const file of rest) {
    if (closure.has(file)) {
      console.error(
        `::error::${file} is statically reachable from the entry — it must load lazily`,
      );
      failed = true;
    }
  }
  for (const file of closure) {
    const notes = (readFileSync(join(dist, file), 'utf8').match(/\buse:"/g) || []).length;
    if (notes > 40) {
      console.error(
        `::error::${file} is on the startup path and carries ${notes} icon definitions — import iconRegistry/iconFill, not iconDefs.ts`,
      );
      failed = true;
    }
  }
}

// Glossary pages render flags and competition types from managed reference
// terms (src/lib/referenceTaxonomyDefinitions.ts). That module once carried the
// admin validation too, so every /tags/:slug visit downloaded zod and the full
// icon set (66KB) and the page went over its Lighthouse script budget.
{
  const pages = files.filter((name) => /^TagDetail-.*\.js$/.test(name));
  if (pages.length === 0) {
    console.error('::error::No TagDetail chunk found — the glossary page check looked at nothing');
    failed = true;
  }
  for (const file of staticClosure(pages)) {
    const contents = readFileSync(join(dist, file), 'utf8');
    const notes = (contents.match(/\buse:"/g) || []).length;
    if (notes > 40 || contents.includes('ZodError')) {
      console.error(
        `::error::${file} is loaded by every glossary page and carries ${notes > 40 ? `${notes} icon definitions` : 'zod'} — keep them in admin modules such as referenceTaxonomyValidation.ts`,
      );
      failed = true;
    }
  }
}

// City transit geometry loads per bucket (scripts/vite/city-network-split.ts):
// a page drawing one city's network fetches a few KB, not every city. A chunk
// holding many cities means something imported cityNetworkGeometry.ts again
// (directly, or for its NETWORK_VIEWBOX — use cityNetworkFrame.ts), and every
// diagram is back to downloading ~230KB. A bucket holds about nine cities.
const MAX_CITIES_PER_CHUNK = 30;
{
  const buckets = files.filter((name) => /^city-network-\d+-.*\.js$/.test(name));
  if (buckets.length < 2) {
    console.error(
      `::error::Expected the city network geometry split into buckets, found ${buckets.length} city-network-<n> chunks (scripts/vite/city-network-split.ts)`,
    );
    failed = true;
  }
  for (const file of files) {
    const cities = (
      readFileSync(join(dist, file), 'utf8').match(/\binterchange\\?["']?\s*:/g) || []
    ).length;
    if (cities > MAX_CITIES_PER_CHUNK) {
      console.error(
        `::error::${file} carries ${cities} city networks — the geometry must load per bucket, not whole`,
      );
      failed = true;
    }
  }
  for (const file of buckets) {
    if (closure.has(file)) {
      console.error(
        `::error::${file} is statically reachable from the entry — it must load lazily`,
      );
      failed = true;
    }
  }
}

// ── MapLibre worker asset ───────────────────────────────────────────────
// maplibre-gl 6 builds its worker URL at runtime from a template variable, so
// no bundler emits the file on its own. When it is missing, Cloudflare Pages'
// SPA fallback answers the request with index.html at `200 text/html`, the
// module worker never starts, and EVERY map on the site renders a blank canvas
// — with no failed request, no console error and a green deploy. That shipped
// undetected for two days. src/config/maplibreWorker.ts bundles it explicitly;
// this asserts the bundling actually happened.
const allAssets = readdirSync(join(buildDir, 'assets'), { recursive: true }).map(String);
const workerAssets = allAssets.filter((f) => /maplibre-gl-worker/.test(f) && f.endsWith('.js'));

if (workerAssets.length === 0) {
  console.error(
    '::error::No MapLibre worker asset in dist/assets. maplibre-gl cannot load its own worker in a bundled build — every map will render blank. See src/config/maplibreWorker.ts.',
  );
  failed = true;
} else {
  for (const f of workerAssets) {
    // The upstream worker imports ./maplibre-gl-shared.mjs (~478 KB) as a
    // sibling. If that survives as a bare specifier the worker is not
    // self-contained and the import 404s at runtime — same blank map.
    const contents = readFileSync(join(buildDir, 'assets', f), 'utf8');
    if (/["']\.\/maplibre-gl-shared\.mjs["']/.test(contents)) {
      console.error(
        `::error::MapLibre worker ${f} still imports "./maplibre-gl-shared.mjs" — the sibling was not bundled in and will 404 at runtime.`,
      );
      failed = true;
    }
  }
}

// The build ID (the commit SHA in CI) must not be compiled into any chunk. It
// lives in index.html's qg-build-id meta (vite.config.ts injectBuildIdMeta).
// A chunk that contains it changes hash on every commit, and so does every
// chunk importing it by filename: with it baked into app-startup and the
// Sentry release injection, each commit renamed ~540 of 672 chunks, so
// returning visitors re-downloaded most of the JS after every deploy.
{
  let buildId = '';
  try {
    buildId = readFileSync('dist/build-id.txt', 'utf8').trim();
  } catch {
    // No build-id.txt: nothing to compare against.
  }
  if (buildId.length >= 7) {
    const carriers = files.filter(
      (f) => f.endsWith('.js') && readFileSync(join(dist, f), 'utf8').includes(buildId),
    );
    if (carriers.length > 0) {
      console.error(
        `::error::The build ID ${buildId} is compiled into ${carriers.length} chunk(s): ${carriers.slice(0, 5).join(', ')}. Read it from the qg-build-id meta (src/utils/buildId.ts) instead, or every commit renames most chunks.`,
      );
      failed = true;
    }
  }
}

if (failed) {
  console.error('Bundle shape check FAILED.');
  process.exit(1);
}

console.log(
  `Bundle shape OK (${files.filter((f) => f.endsWith('.js')).length} JS chunks scanned; entry closure ${closure.size} chunks / ${closureKb.toFixed(0)}KB raw / ${closureGzipKb.toFixed(0)}KB gzip).`,
);
