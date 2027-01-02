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
 * `settings` (34 KB) were core whole for a few keys; what remains is what the
 * trip bar, trip titles and trip phase labels render. The rest of the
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
  'events.state',
  'claimOrRegister.footer',
  'footer',
  'header',
  'home',
  'hub',
  'i18n',
  'navigation',
  'pwa',
  'search',
  'status',
  'theme',
  // Partial namespaces: only the keys startup modules render.
  'help.quick_exit', // QuickExitFloating
  'help.quick_exit_aria', // QuickExitFloating
  'score.levelUp', // CommunityLevelUpToast
  'sos.alert.needsHelp', // inbox alert title (header)
  'sos.button', // breadcrumb
  'sos.inbox', // inbox alerts (header)
  // The same alerts once an SOS is answered or ended.
  'sos.status.answer',
  'sos.status.clear',
  'sos.status.contactYou',
  'sos.status.endedMine',
  'sos.status.saysOk',
  'sos.status.someone',
  'sos.status.speakBody',
  'sos.status.spokeBy',
  'sos.status.spokeYou',
  'trips.capture.unscheduled', // TripContextBar
  'trips.card.untitled', // tripTitle
  'trips.contextBar', // TripContextBar
  'trips.dialog.create.defaultTitle', // tripTitle
  'trips.phase', // tripPhase
  'trips.tabs.places', // TripContextBar
  'trips.tabs.reservations', // TripContextBar
  'trips.today.title', // TripContextBar
  'trips.workspace.keepPlanning', // TripContextBar
  'trips.workspace.memories', // TripContextBar
  'trips.workspace.prepare', // TripContextBar
] as const;
