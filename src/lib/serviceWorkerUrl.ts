/**
 * The service worker script URL, as a Trusted Types `TrustedScriptURL` where
 * the browser supports them.
 *
 * `navigator.serviceWorker.register()` is a Trusted Types sink. Under the
 * report-only `require-trusted-types-for 'script'` policy
 * (functions/_lib/securityHeaders.ts) a plain string there was reported on
 * every page load, and Lighthouse lists it as a DevTools issue (Best Practices).
 * A named policy that accepts exactly one fixed same-origin URL closes the sink
 * without a default policy, which would silently accept every other string.
 */
export const SERVICE_WORKER_PATH = '/sw.js';

interface TrustedTypesLike {
  createPolicy: (
    name: string,
    rules: { createScriptURL: (input: string) => string },
  ) => { createScriptURL: (input: string) => unknown };
}

let policy: { createScriptURL: (input: string) => unknown } | null | undefined;

export function serviceWorkerScriptUrl(): string {
  if (policy === undefined) {
    const tt = (globalThis as { trustedTypes?: TrustedTypesLike }).trustedTypes;
    try {
      policy = tt
        ? tt.createPolicy('qg-service-worker', {
            createScriptURL: (input) => {
              if (input !== SERVICE_WORKER_PATH) throw new TypeError(`unexpected SW url ${input}`);
              return input;
            },
          })
        : null;
    } catch {
      policy = null;
    }
  }
  // TrustedScriptURL is accepted wherever the DOM types say `string | URL`.
  return (policy ? policy.createScriptURL(SERVICE_WORKER_PATH) : SERVICE_WORKER_PATH) as string;
}
