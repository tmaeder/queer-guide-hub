import { withSentry } from '@/lib/sentryClient';
import { hasAnalyticsConsent } from '@/lib/analyticsConsent';
import { readSentryRelease } from '@/utils/buildId';
import { scrubSecretPaths } from '@/lib/scrubSecretPaths';

/**
 * Consent-gated Sentry init.
 *
 * Sentry is a third-party (US) error-diagnostics processor. The Cookie and
 * Privacy policies state that optional analytics & diagnostics load only with
 * the user's consent, so — like the Umami loader in `analyticsLoader.ts` — we
 * never call `Sentry.init` until the user has granted analytics consent. Consent
 * is read straight from localStorage (no React, no lazy chunk) so it works even
 * if the banner UI failed to load, and we "fail closed": no consent → no Sentry.
 *
 * We gate on the same `analytics` preference flag as Umami (the cookie dialog
 * groups usage analytics and error diagnostics together) via the shared
 * `src/lib/analyticsConsent.ts`, which is the one implementation of that rule.
 * Deliberately `hasAnalyticsConsent` and not `analyticsAllowed`: this is crash
 * diagnostics, and a consenting visitor should keep getting their crashes
 * reported whether or not they are driving the browser with Playwright.
 */

let initialized = false;

interface UrlBearingEvent {
  transaction?: string;
  request?: { url?: string };
}

/** Claim and invite links are bearer tokens; keep them out of events. */
function scrubEventUrls<T extends UrlBearingEvent>(event: T): T {
  if (event.request?.url) event.request.url = scrubSecretPaths(event.request.url);
  if (event.transaction) event.transaction = scrubSecretPaths(event.transaction);
  return event;
}

function initSentry(): void {
  if (initialized) return;
  if (!import.meta.env.VITE_SENTRY_DSN) return;
  withSentry((Sentry) => {
    if (initialized) return;
    initialized = true;
    Sentry.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      environment: import.meta.env.MODE,
      release: readSentryRelease(),
      integrations: [
        Sentry.browserTracingIntegration(),
        // Session replay disabled: captures user content which may include PII.
        // Re-enable with maskAllText:true + blockAllMedia:true after a privacy review.
        Sentry.feedbackIntegration({ autoInject: false }),
      ],
      tracesSampleRate: 0.1,
      // Session replay off.
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      beforeBreadcrumb(breadcrumb) {
        const data = breadcrumb.data;
        if (data) {
          for (const key of ['from', 'to', 'url']) {
            if (typeof data[key] === 'string') data[key] = scrubSecretPaths(data[key]);
          }
        }
        return breadcrumb;
      },
      beforeSendTransaction: scrubEventUrls,
      beforeSend(event) {
        // Strip user context that may contain PII before sending to Sentry.
        if (event.user) {
          // Keep only a stable anonymous id; drop email, username, ip_address.
          const { id } = event.user;
          event.user = id ? { id } : undefined;
        }
        return scrubEventUrls(event);
      },
      ignoreErrors: [
        'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications',
        /Loading chunk .* failed/,
        /Failed to fetch dynamically imported module/,
        'Lock was stolen by another request',
        'AbortError: Lock was stolen by another request',
      ],
    });
  });
}

/**
 * Initialize Sentry now if consent is already granted, and arm a listener so it
 * initializes the moment the user opts in during this session (no reload).
 */
export function installSentry(): void {
  if (typeof window === 'undefined') return;

  if (hasAnalyticsConsent()) initSentry();

  window.addEventListener('cookieConsentUpdated', (e: Event) => {
    const detail = (e as CustomEvent).detail as { analytics?: boolean } | undefined;
    if (detail?.analytics === true) initSentry();
  });
}
