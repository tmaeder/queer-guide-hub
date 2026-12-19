/**
 * The `en.json` strings bundled into the startup JavaScript.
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
 * An entry is a whole namespace or a dotted path into one. Use a path when the
 * startup graph needs only a corner of a large namespace: `trips` (30 KB) and
 * `settings` (34 KB) were core whole for ~2 KB of keys the trip bar, the
 * create/add-to-trip dialogs and the trip phase labels render. The rest of the
 * namespace is deferred and merged in when `en-strings` arrives.
 *
 * `src/i18n/__tests__/coreNamespaces.test.ts` walks that graph and fails when a
 * startup module names a key not covered here. Add it here; do not silence the
 * test.
 */
export const CORE_EN_KEYS = [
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
  'status',
  'theme',
  // Partial namespaces: only the keys startup modules render.
  'trips.addPlace.unassigned', // AddToTripDialog
  'trips.addTo', // AddToTripDialog
  'trips.capture.unscheduled', // TripContextBar
  'trips.contextBar', // TripContextBar
  'trips.dialog.create', // CreateTripDialog, CityCountryAutocomplete, tripTitle
  'trips.phase', // tripPhase
  'trips.tabs.reservations', // TripContextBar
  'trips.toast.created', // CreateTripDialog
  'trips.toast.createdDescription', // CreateTripDialog
  'trips.toast.error', // CreateTripDialog
  'trips.today.title', // TripContextBar
  'trips.workspace.keepPlanning', // TripContextBar
  'trips.workspace.memories', // TripContextBar
  'trips.workspace.prepare', // TripContextBar
] as const;
