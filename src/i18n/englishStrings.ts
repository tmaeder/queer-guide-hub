/**
 * The non-core English strings (see ./coreNamespaces.ts) arrive as a separate
 * chunk. This module owns that one request and the readiness signal, so
 * src/utils/lazyRetry.ts can wait for the strings without importing i18n.
 *
 * Not started from src/main.tsx on purpose: there it downloaded alongside the
 * startup chunks and, on a slow connection, delayed the first paint that does
 * not need it. src/i18n/index.ts starts it once the startup code runs, which is
 * when the first route chunk — the first thing that does need it — starts too.
 */
type Bundle = Record<string, unknown>;

let pending: Promise<Bundle> | null = null;

function importRest(): Promise<Bundle> {
  return import('virtual:qg-en-rest').then((module) => module.default as Bundle);
}

/** Starts (once) and returns the download of the non-core English strings. */
export function loadEnglishRest(): Promise<Bundle> {
  if (!pending) {
    pending = importRest().catch(
      // One retry: a deploy-window miss on a hashed chunk is usually transient.
      () => new Promise<void>((resolve) => setTimeout(resolve, 500)).then(importRest),
    );
    // A failed download must not stay cached forever; the next caller retries.
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
}

let ready: Promise<void> = Promise.resolve();
let settled = true;

/** Registered by src/i18n/index.ts once it has merged the bundle. */
export function setEnglishReady(promise: Promise<unknown>): void {
  settled = false;
  ready = promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
}

/**
 * Resolves when the full English strings are in i18n, or after `timeoutMs`.
 * Lazy routes await this so they never render a raw key; the timeout keeps a
 * failed download from holding a page blank (it then renders with the inline
 * `t(key, default)` fallbacks and updates when the strings arrive).
 */
export function waitForEnglish(timeoutMs = 3000): Promise<void> {
  if (settled) return Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    ready,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
