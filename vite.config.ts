import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { visualizer } from 'rollup-plugin-visualizer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { inlineEntryCss } from './scripts/vite/inline-entry-css.ts';
import { startupChunk } from './scripts/vite/startup-chunk.ts';
import { enLocaleSplit } from './scripts/vite/en-locale-split.ts';
import { CORE_EN_KEYS } from './src/i18n/coreNamespaces.ts';
import { cityNetworkChunkGroups, cityNetworkSplit } from './scripts/vite/city-network-split.ts';
import { CITY_NETWORK_BUCKETS } from './src/components/home/subway/cityNetworkBucket.ts';
import { CITY_NETWORKS } from './src/components/home/subway/cityNetworkGeometry.ts';
import { iconSplit, iconTable } from './scripts/vite/icon-split.ts';
import { ICON_DEFS } from './src/components/transit/iconDefs.ts';
import { TRANSIT_ICON_PATHS } from './src/components/transit/transitIconPaths.ts';
import { STARTUP_ICONS } from './src/components/transit/startupIcons.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const startup = startupChunk(path.join(__dirname, 'src'));

// The commit this bundle was built from. Names the build in /build-id.txt
// (src/utils/buildVersion.ts) and is the Sentry release, both for the
// source-map upload below and for the runtime tag the client reports.
//
// CF_PAGES_COMMIT_SHA is injected only by Cloudflare's OWN Pages build system,
// and this project does not use it: .github/workflows/deploy-pages.yml builds
// in a GitHub Actions runner and pushes the result with `wrangler pages
// deploy`. So it was never set on the live deploy path and the timestamp
// always won — measured on prod 2026-08-21, /build-id.txt served
// `local-1787327428937`, naming no commit, and the Sentry release was
// the empty string on every release ever shipped. GITHUB_SHA is set
// automatically in every Actions runner, so it covers deploy-pages.yml and the
// mirror build with nothing declared in either workflow. CF_PAGES_COMMIT_SHA
// stays first in case the native Pages build is ever reconnected.
const COMMIT_SHA = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || '';

// Pinned per build. Published as /build-id.txt and as the qg-build-id meta tag
// in index.html (never in a chunk, see injectBuildIdMeta); src/utils/buildVersion.ts
// compares the two to detect that a new version shipped while a tab is open.
const BUILD_ID = COMMIT_SHA || `local-${Date.now()}`;

// Emit /build-id.txt (and /asset-list.txt, see below) into the build output so the running app can
// fetch it on visibilitychange and compare against the build it booted
// with. Served by CF Pages with the default /*.txt cache rule (5 min).
function emitBuildIdFile(): Plugin {
  return {
    name: 'emit-build-id-file',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist');
      try {
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'build-id.txt'), BUILD_ID + '\n', 'utf8');
        // Every hashed script and stylesheet this build emitted, one path per
        // line. scripts/smoke-pages.sh reads it from the live site to sweep the
        // lazily loaded route chunks no HTML references (the scheduled smoke
        // run has no dist/ of its own), and the deploy diffs it against the
        // previous build's list to purge every newly emitted chunk once origin
        // serves it. A chunk requested during the deploy window can be cached
        // as the HTML fallback under `immutable` for a year, on one edge only:
        // /assets/js/Eyebrow-* and IntentPageLayout-* did that on 2026-11-20.
        const assetsDir = path.join(outDir, 'assets');
        const assets: string[] = [];
        const walk = (dir: string) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.(js|css)$/.test(entry.name)) {
              assets.push('/' + path.relative(outDir, full).split(path.sep).join('/'));
            }
          }
        };
        if (fs.existsSync(assetsDir)) walk(assetsDir);
        fs.writeFileSync(
          path.join(outDir, 'asset-list.txt'),
          assets.sort().join('\n') + '\n',
          'utf8',
        );
      } catch {
        // Best-effort: if the dist dir isn't writable the version-check
        // util simply gets a 404 and skips its notification.
      }
    },
  };
}

// Publish the build ID in index.html, NOT in a chunk. Anything compiled into
// a chunk changes that chunk's content hash, and since chunks import each other
// by hashed filename the change ripples up through every importer: with the
// commit SHA compiled into app-startup (via __BUILD_ID__) and into index/vendor
// (via the Sentry plugin's release injection), every commit renamed 540 of 672
// chunks, including commits that changed nothing in src/ (measured: an
// edge-only change, #5500). Returning visitors re-downloaded most of the JS
// after every deploy, and every one of those new URLs could be cached as the
// HTML fallback during the deploy window. index.html is never hashed and is
// revalidated on every load, so the ID costs nothing there; src/utils/buildId.ts
// reads it back.
function injectBuildIdMeta(): Plugin {
  return {
    name: 'inject-build-id-meta',
    transformIndexHtml(html) {
      return html.replace(
        '</head>',
        `    <meta name="qg-build-id" content="${BUILD_ID}" />\n  </head>`,
      );
    },
  };
}

// Prevent Cloudflare Rocket Loader from mangling ES module script tags
function cfRocketLoaderBypass(): Plugin {
  return {
    name: 'cf-rocket-loader-bypass',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace(/<script(?![^>]*data-cfasync)/g, '<script data-cfasync="false"');
    },
  };
}

// Enforce boundaries using module IDs before chunks are minified or source maps
// are uploaded/deleted. Chunk names alone miss code merged into the app entry.
const DEFERRED_STARTUP_MODULES = [
  '/src/components/trips/AddToTripDialog.tsx',
  '/src/components/trips/CreateTripDialog.tsx',
  '/src/components/trips/create/CityCountryAutocomplete.tsx',
  '/src/hooks/usePageFetchers.ts',
  '/src/components/notifications/SignalPanel.tsx',
  '/src/components/audio/AudioMiniBar.tsx',
];

function enforceStartupBoundaries(): Plugin {
  return {
    name: 'startup-boundaries',
    apply: 'build',
    generateBundle(_options, bundle) {
      const queue = Object.values(bundle)
        .filter((chunk) => chunk.type === 'chunk' && chunk.isEntry)
        .map((chunk) => chunk.fileName);
      const visited = new Set<string>();
      while (queue.length) {
        const name = queue.pop()!;
        if (visited.has(name)) continue;
        visited.add(name);
        const chunk = bundle[name];
        if (!chunk || chunk.type !== 'chunk') continue;
        queue.push(...chunk.imports);
        for (const id of Object.keys(chunk.modules)) {
          const modulePath = id.replaceAll('\\', '/');
          if (DEFERRED_STARTUP_MODULES.some((suffix) => modulePath.endsWith(suffix))) {
            this.error(`Startup boundary violated: ${id} is statically reachable from ${name}`);
          }
        }
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  test: {
    globals: true,
    environment: 'jsdom',
    // `functions/` is the Cloudflare Pages edge tree. It is NOT under src/, so
    // a test placed there was previously never executed by any runner — the
    // same gap that hid 38 of 45 edge-function tests until 2026-08-02.
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'functions/**/*.{test,spec}.ts'],
    setupFiles: ['./src/test/setup.ts'],
    // maplibre asks for its worker as `?worker&url`, which Vite's test
    // transform refuses to resolve ("Denied ID"). The failure is a COLLECTION
    // error, so the whole suite reports 0 tests — eight files across the repo
    // (VenueDetail.parts, EventDetail, EntityDetail, SearchResults, Venues,
    // HotelDetail…) had been silently contributing nothing, and the count
    // looked healthy because vitest reports "N passed" for the files that did
    // collect. Aliasing the worker to a stub fixes the class rather than
    // adding a per-file `vi.mock` each time someone trips over it.
    alias: [
      {
        find: /maplibre-gl\/dist\/maplibre-gl-worker\.mjs\?worker&url$/,
        replacement: path.resolve(__dirname, './src/test/stubs/emptyWorkerUrl.ts'),
      },
    ],
    // 5s default flakes under parallel load (saturated CI workers /
    // concurrent local suites); headroom above asyncUtilTimeout (5s)
    // set in src/test/setup.ts.
    testTimeout: 15000,
    // Console interception is OFF because it races with worker teardown and
    // fails the whole run: `EnvironmentTeardownError: Closing rpc while
    // "onUserConsoleLog" was pending`, with 1569/1569 files and 14326/14326
    // tests PASSED and an exit code of 1. Seen intermittently on `main` itself
    // (runs 37121870320, 37120790029 on 2026-10-03) and on a PR re-run whose
    // first run of identical code was green — so it blocks merges and silently
    // disarms auto-merge, and retrying the 17-minute job only hides it.
    //
    // The race is in vitest's own intercept layer, not in a test. Writes are
    // buffered and flushed from a QUEUED MICROTASK (`schedule()` →
    // `sendLog()` → `rpc.onUserConsoleLog` in vitest/dist/chunks/console.*.js),
    // so the RPC is issued strictly AFTER the console call returns. Any write
    // near the end of a file can therefore still be in flight when the
    // environment is torn down. The file vitest names is wherever the worker's
    // state pointer happened to be, NOT proof that file logged —
    // `editDeepLink.test.tsx` produces no console output at all when run alone.
    //
    // Nor is there one stray write to silence. `src/components/cms` alone —
    // 59 of 1569 files — emits 8 late writes from 5 distinct sources, every
    // one from a useEffect/async path that resolves after its test ended:
    // React act warnings (CityAutocompleteField, TestComponent), a PostgREST
    // 42501 on admin_content_views, and two `vi.mock` partial-mock errors.
    // That is ~200 racing writes across a full run; chasing them one at a
    // time leaves the next one free to re-break `main`.
    //
    // This removes the RPC rather than ignoring the error: with the flag,
    // `setupConsoleLogSpy()` is never installed and console goes straight to
    // the process streams. The alternative, `dangerouslyIgnoreUnhandledErrors`,
    // would swallow every unhandled rejection including real ones.
    // Cost is only presentation: logs lose their `stdout | file > test` header
    // and the `silent` option stops applying. CI does not pass `--silent`, so
    // the same lines were already being printed.
    disableConsoleIntercept: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.{test,spec}.{ts,tsx}',
        'src/test/**',
        'src/**/__tests__/**',
        'src/**/*.d.ts',
        'src/main.tsx',
        'src/vite-env.d.ts',
        'src/integrations/supabase/types.ts',
      ],
      // Phase 6 floor (last bumped 2026-05-16, ratchet 2). Thresholds
      // tuned just below current measured coverage so this commit doesn't
      // break CI but new code can't ratchet down. Bump these every quarter
      // as coverage rises.
      // Measured at ratchet 2: lines 39.48, statements 37.34, branches 28.91, functions 30.46.
      thresholds: {
        lines: 38,
        statements: 36,
        branches: 27,
        functions: 28,
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: parseInt(process.env.PORT || '8080'),
  },
  plugins: [
    react(),
    tailwindcss(),
    cfRocketLoaderBypass(),
    enforceStartupBoundaries(),
    emitBuildIdFile(),
    injectBuildIdMeta(),
    inlineEntryCss(),
    enLocaleSplit({
      localePath: path.join(__dirname, 'src/i18n/locales/en.json'),
      core: CORE_EN_KEYS,
      // Component tests read English through the real i18n instance.
      everythingInCore: Boolean(process.env.VITEST),
    }),
    iconSplit({
      table: iconTable(ICON_DEFS, TRANSIT_ICON_PATHS),
      core: STARTUP_ICONS,
      // Component tests draw icons on the first render.
      everythingInCore: Boolean(process.env.VITEST),
    }),
    cityNetworkSplit({
      networks: CITY_NETWORKS,
      geometryPath: path.join(__dirname, 'src/components/home/subway/cityNetworkGeometry.ts'),
      // Component tests draw networks on the first render.
      everythingLoaded: Boolean(process.env.VITEST),
    }),
    startup.plugin,
    mode === 'production' &&
      sentryVitePlugin({
        org: process.env.SENTRY_ORG || 'maedertobiassimon',
        project: process.env.SENTRY_PROJECT || 'javascript-react',
        authToken: process.env.SENTRY_AUTH_TOKEN,
        release: {
          name: COMMIT_SHA || undefined,
          // Don't compile the release into the chunks (see injectBuildIdMeta):
          // src/sentry.ts passes it to Sentry.init from the build-id meta, and
          // source maps resolve through the content-derived debug IDs.
          inject: false,
        },
        sourcemaps: {
          filesToDeleteAfterUpload: ['./dist/assets/js/*.map'],
        },
        telemetry: false,
      }),
    process.env.BUNDLE_STATS === '1' &&
      visualizer({
        filename: 'bundle-baselines/stats.html',
        template: 'treemap',
        gzipSize: true,
        brotliSize: true,
        sourcemap: false,
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Shared edge evidence parsers keep their pinned Deno npm specifier.
      'npm:parse5@8.0.1': 'parse5',
    },
    // One React instance even if a dependency ships its own copy.
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    // Pre-bundle clsx + tailwind-merge + cva (the trio used by
    // `src/lib/utils.ts#cn()` on every page) so rolldown sees them as
    // canonical shared modules. Without this, recharts pre-bundles clsx
    // into its own chunk and every cn() consumer transitively static-
    // imports the recharts chunk — dragging ~92 KB onto pages that don't
    // use any chart.
    include: ['clsx', 'tailwind-merge', 'class-variance-authority'],
    // maplibre-gl 6 derives its worker URL at runtime from a template
    // variable, so the dep optimizer can't emit maplibre-gl-worker.mjs and the
    // map hangs forever in dev. Excluding it serves maplibre from source.
    //
    // The production build has the SAME defect — "prod build is unaffected"
    // stood in this comment while every map on the live site was dead. It is
    // fixed in src/config/maplibreWorker.ts, which bundles the worker
    // explicitly and hands MapLibre the URL; do not assume a bundler can
    // resolve that runtime path.
    exclude: ['maplibre-gl'],
  },
  // Workers are a SEPARATE rolldown build and it does not inherit `build.minify`
  // below — the maplibre worker emitted at 615 KB of tab-indented source until
  // this was set. Check the emitted size, not the config, after a vite bump.
  worker: {
    rolldownOptions: {
      output: { minify: mode === 'production' },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        minify:
          mode === 'production' ? { compress: { dropConsole: true, dropDebugger: true } } : false,
        comments: mode === 'production' ? { legal: false } : undefined,
        // Vendor chunking via rolldown's native `codeSplitting` (replaces the
        // old `manualChunks` callback). We MUST use codeSplitting (not
        // manualChunks) because the Vite/rolldown `__vitePreload` runtime helper
        // is a virtual module (`\0vite/preload-helper.js`) emitted natively by
        // rolldown — it does NOT pass through `manualChunks`. Left to itself
        // rolldown parked the helper inside the first lazy chunk it landed in
        // (`pdfjs`), and since EVERY chunk that does a dynamic import() imports
        // the helper, the entry then statically pulled that 428KB pdfjs chunk
        // onto the critical path of every page. The first group below re-homes
        // the helper into `vendor` (already modulepreloaded).
        //
        // Groups are matched by `test` (regex on module id). Equal priority →
        // lower array index wins, so this list preserves the exact order of the
        // former manualChunks if-chain (e.g. d3-* → `graph` before `recharts`).
        // minSize/minShareCount floors force every matched module into its group
        // regardless of size or how many entries use it (manualChunks semantics).
        codeSplitting: {
          minSize: 0,
          minModuleSize: 0,
          minShareCount: 1,
          groups: [
            // Consolidate only source modules already statically needed by the
            // app bootstrap. The tiny first-paint closure and lazy routes stay out.
            startup.group,
            // The core English strings (scripts/vite/en-locale-split.ts) are a
            // virtual module outside src/, so the startup group above does not
            // see them. Their own chunk: it loads in parallel with app-startup,
            // and a copy edit no longer renames the startup code chunk.
            // scripts/check-bundle-shape.mjs budgets the two together.
            { name: 'en-core', test: /qg-en-core/, priority: 1 },
            // Icon drawing data (scripts/vite/icon-split.ts): the startup icons
            // load in parallel with app-startup, the rest is deferred.
            { name: 'icons-core', test: /qg-icons-core/, priority: 1 },
            { name: 'icons-rest', test: /qg-icons-rest/, priority: 50 },
            // Per-bucket transit geometry (scripts/vite/city-network-split.ts):
            // a page loads only the buckets of the cities it draws.
            ...cityNetworkChunkGroups(CITY_NETWORK_BUCKETS),
            // Let the signed-in review entry read start while the React startup chunk loads.
            {
              name: 'session-data',
              test: /\/src\/(?:integrations\/supabase\/(?:client|untyped)|utils\/queryOptimizations|lib\/(?:mfa|sentryClient|analyticsConsent))\.ts$/,
              priority: 2,
              includeDependenciesRecursively: false,
            },
            // Deferred English strings (scripts/vite/en-locale-split.ts). Named so
            // the asset is recognisable and never starts with the `_virtual_`
            // prefix Rolldown gives \0-prefixed modules.
            { name: 'en-strings', test: /qg-en-rest/, priority: 50 },
            // __vitePreload helper → vendor (must win, hence highest priority)
            { name: 'vendor', test: /preload-helper/, priority: 100 },
            // Map glyph serialization uses react-dom/server only on map routes.
            // The broad React group below otherwise pulls the server renderers
            // into every public page, including the text-only homepage hero.
            {
              name: 'react-server',
              test: /node_modules\/react-dom\/(?:server(?:\.|\/)|cjs\/react-dom-server)/,
              priority: 10,
            },
            // React core MUST be in its own chunk to avoid circular deps
            {
              name: 'vendor',
              test: /node_modules\/(?:react\/|react-dom\/(?!(?:server|cjs\/react-dom-server)))/,
              priority: 20,
            },
            { name: 'router', test: /node_modules\/react-router\// },
            // Styling micro-deps (clsx + tailwind-merge + cva) → shared-utils-v2, which
            // is already on every page's preload list. Without this rolldown
            // homes the canonical clsx inside the RECHARTS chunk (its biggest
            // sharer), so the entry statically imports recharts — which chains
            // to graph (d3) and tiptap — on every public page (~1.2 MB raw).
            // See docs/perf/recharts-cross-route-leak.md. NOTE: this is the
            // ordered-group variant, NOT the priority-100 group that failed in
            // #1122 — measured entry sizes below before merging.
            {
              // The v2 suffix deliberately rotates the public asset URL. A
              // Cloudflare edge cached the prior chunk as HTML, and Pages
              // deployments cannot purge that response without a zone token.
              name: 'shared-utils-v2',
              test: /node_modules\/(clsx|tailwind-merge|class-variance-authority|use-sync-external-store)\//,
            },
            { name: 'shared-utils-v2', test: /node_modules\/date-fns\// },
            // React Email/Tiptap and Radix both use Floating UI. Give those
            // shared primitives their own home so public popovers never pull
            // in the lazy email editor's entire Tiptap chunk.
            { name: 'floating-ui', test: /node_modules\/@floating-ui\// },
            { name: 'graph', test: /node_modules\/(react-force-graph|force-graph|d3-)/ },
            { name: 'exceljs', test: /node_modules\/exceljs\// },
            { name: 'maplibre', test: /node_modules\/(maplibre-gl|@protomaps)\// },
            {
              name: 'tiptap',
              test: /node_modules\/(@tiptap|prosemirror-)\//,
            },
            { name: 'pdfjs', test: /node_modules\/pdfjs-dist\// },
            { name: 'mammoth', test: /node_modules\/mammoth\// },
            // Both our field metrics and Sentry use web-vitals. Give it a
            // neutral home so the startup metrics import cannot pull in the
            // entire optional diagnostics SDK through a shared dependency.
            { name: 'web-vitals', test: /node_modules\/web-vitals\// },
            { name: 'sentry', test: /node_modules\/@sentry\// },
            { name: 'i18n', test: /node_modules\/(i18next|react-i18next)/ },
            { name: 'framer-motion', test: /node_modules\/(motion|motion-dom|motion-utils)\// },
            { name: 'radix', test: /node_modules\/@radix-ui\// },
            { name: 'react-query', test: /node_modules\/@tanstack\/(react-query|query-)/ },
            { name: 'supabase', test: /node_modules\/@supabase\// },
            { name: 'recharts', test: /node_modules\/(recharts|victory-vendor)\// },
            { name: 'xyflow', test: /node_modules\/@xyflow\// },
            { name: 'dnd-kit', test: /node_modules\/@dnd-kit\// },
            // Keep scheduler with React
            { name: 'vendor', test: /node_modules\/scheduler\// },
          ],
        },
        // Optimize for Cloudflare Pages
        assetFileNames: (assetInfo) => {
          const name = assetInfo.name || 'asset';
          const info = name.split('.');
          const ext = info[info.length - 1];
          if (/png|jpe?g|svg|gif|tiff|bmp|ico/i.test(ext)) {
            return `assets/images/[name]-[hash][extname]`;
          }
          if (/css/i.test(ext)) {
            return `assets/css/[name]-[hash][extname]`;
          }
          return `assets/[name]-[hash][extname]`;
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
      },
    },
    cssCodeSplit: true,
    minify: mode === 'production' ? 'oxc' : false,
    // Strip heavy route-only chunks from the entry's modulepreload list.
    // These get loaded lazily by the routes that need them; preloading on
    // every page wastes ~600 KB on first paint.
    modulePreload: {
      resolveDependencies(_filename, deps) {
        const skip =
          /\b(recharts|graph|exceljs|pdfjs|mammoth|tiptap|maplibre|framer-motion|xyflow|dnd-kit)-[A-Za-z0-9_-]+\.js$/;
        return deps.filter((d) => !skip.test(d));
      },
    },
    // Cloudflare Pages optimization
    target: 'es2022',
    sourcemap: mode === 'production' ? 'hidden' : true,
    ...(mode === 'production' && {
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1000,
    }),
  },
}));
