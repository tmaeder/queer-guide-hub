/**
 * Top-level `en.json` namespaces bundled into the startup JavaScript.
 *
 * Everything else in `en.json` ships as its own hashed chunk
 * (`virtual:qg-en-rest`, scripts/vite/en-locale-split.ts) that starts
 * downloading from the first-paint entry, in parallel with the app. Until the
 * 2026-12-19 split the whole 418KB file was compiled into `app-startup`, which
 * every page must download before React renders anything; the namespaces here
 * are ~100KB of it.
 *
 * WHAT BELONGS HERE: any namespace a module in the startup graph (the static
 * imports of src/app-bootstrap.tsx and src/main.tsx) can render. Lazy routes
 * wait for the rest bundle before they render (src/utils/lazyRetry.ts), so
 * they never show a missing string; the startup shell (header, footer, search,
 * trip bar, dialogs it owns) does not wait, so its namespaces must be here.
 *
 * `src/i18n/__tests__/coreNamespaces.test.ts` walks that graph and fails when a
 * startup module names a namespace missing from this list. Add it here; do not
 * silence the test.
 */
export const CORE_EN_NAMESPACES = [
  'a11y',
  'audio',
  'auth',
  'breadcrumb',
  'common',
  'errorToast',
  'footer',
  'header',
  'help',
  'home',
  'hub',
  'i18n',
  'navigation',
  'pwa',
  'search',
  'settings',
  'status',
  'theme',
  'trips',
] as const;
