import React, { lazy } from 'react';
import { waitForEnglish } from '@/i18n/englishStrings';
import { waitForIcons } from '@/components/transit/iconRegistry';

/**
 * A lazy component renders once its code, the deferred English strings and the
 * deferred icons are in (each wait is capped, so a failed download cannot hold
 * a page blank). Without the icon wait a route's icons would draw a moment
 * after the route.
 */
function withEnglish<M>(load: Promise<M>): Promise<M> {
  return Promise.all([load, waitForEnglish(), waitForIcons()]).then(([module]) => module);
}

/**
 * Retry wrapper for React.lazy — handles chunk load failures after deploys.
 *
 * Strategy:
 * 1. First attempt: the dynamic import as written.
 * 2. On rejection (most often a stale hashed chunk after a new deploy):
 *    wait briefly, then retry the import once. The retry hits the network
 *    fresh and can succeed if the service worker was holding a poisoned
 *    entry that's since been evicted.
 * 3. If the retry still fails, hard-reload once (gated by sessionStorage)
 *    so the browser re-requests index.html and picks up the current
 *    chunk hashes. The reload guard prevents an infinite loop.
 */
/**
 * Guard against a dynamic import that *resolves* but yields a module with no
 * usable `default` export. This happens during the deploy window when a stale
 * `index.html` requests a chunk hash that the new deploy serves as a different
 * (or partially-initialised) module. Without this guard React.lazy reads
 * `.default` off `undefined` and throws the cryptic "Cannot read properties of
 * undefined (reading 'default')", crashing the route. Throwing here instead
 * routes the failure into retryDynamicImport's retry → reload recovery.
 */
function ensureDefaultExport<T>(mod: { default: T } | undefined | null): { default: T } {
  if (mod == null || typeof mod.default === 'undefined') {
    throw new Error(
      'lazyRetry: dynamic import resolved without a default export (stale/partial chunk)',
    );
  }
  return mod;
}

// The constraint mirrors React's own `lazy<T extends ComponentType<any>>`.
// The previous `ComponentType<unknown>` erased props to `unknown`, so wrapping a
// component that actually takes props (e.g. MapShell) failed at its call site
// with "not assignable to type 'IntrinsicAttributes'". Keeping React's exact
// constraint preserves each component's own props contract.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors React.lazy's own signature; narrowing it erases callers' props
export function lazyRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(() => withEnglish(retryDynamicImport(() => factory().then(ensureDefaultExport))));
}

/**
 * Variant for non-critical UI (cookie banner, install banner, FAB). If
 * the chunk genuinely cannot load even after a retry + reload, we render
 * NOTHING rather than crash the whole app or show an error. The banner
 * being temporarily absent is strictly better than a blank screen.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see lazyRetry
export function lazyOptional<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(() =>
    withEnglish(retryDynamicImport(() => factory().then(ensureDefaultExport))).catch(() => {
      // Final fallback: render-nothing component. React.lazy requires
      // a module shape with a `default` export.
      return { default: (() => null) as unknown as T };
    }),
  );
}

// A recovery reload is allowed at most once per path within this window.
// Within the cooldown the chunk is genuinely broken (we JUST reloaded and it
// still fails), so surface the error instead of loop-reloading. Outside it,
// each new deploy gets its own reload — the previous boolean guard lasted the
// whole tab session, so a long-lived tab crashed to the error boundary on the
// SECOND deploy that invalidated its chunks.
const RELOAD_COOLDOWN_MS = 60_000;

function retryDynamicImport<T>(factory: () => Promise<T>): Promise<T> {
  return factory().catch((firstErr) => {
    // Brief delay before retry so the network/SW has a moment to settle.
    return new Promise<void>((resolve) => setTimeout(resolve, 250)).then(factory).catch(() => {
      // Retry also failed — hard reload so the browser re-requests
      // index.html and picks up the current chunk hashes.
      const key = 'chunk-reload-' + window.location.pathname;
      try {
        const lastReloadAt = Number(sessionStorage.getItem(key)) || 0;
        if (Date.now() - lastReloadAt > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          // Never-resolving promise: keep React in Suspense state
          // while the page reloads.
          return new Promise<T>(() => {});
        }
      } catch {
        // sessionStorage may be unavailable (private mode, sandbox).
      }
      throw firstErr;
    });
  });
}
