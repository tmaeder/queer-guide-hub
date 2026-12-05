/**
 * Real-user Core Web Vitals (field data). Lighthouse CI is lab-only; this is
 * the source of truth for LCP / INP / CLS / TTFB.
 *
 * Sent as one `web_vital` event per metric through `trackConsentedEvent`, the
 * existing consent-gated first-party path — no second tracker. Without
 * analytics consent (or with DNT / automation) nothing is sent.
 *
 * `route` is the template of the page the document LOADED on. LCP and TTFB
 * belong to that load, and CLS / INP accumulate over the document's life, so
 * attributing all four to the landing route keeps one consistent key.
 */
import { onCLS, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';
import { trackConsentedEvent } from '@/utils/consentedAnalytics';
import { routeTemplate } from '@/utils/autoFileError';
import { readBuildId } from '@/utils/buildId';
import { analyticsAllowed } from '@/lib/analyticsConsent';

export function deviceClass(width: number): 'mobile' | 'tablet' | 'desktop' {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

export function vitalPayload(
  metric: Metric,
  route: string,
  device: string,
): Record<string, string> {
  // CLS is unitless (keep 3 decimals); the rest are milliseconds.
  const value = metric.name === 'CLS' ? metric.value.toFixed(3) : String(Math.round(metric.value));
  return {
    metric: metric.name,
    value,
    rating: metric.rating,
    route,
    device,
    nav: metric.navigationType,
    build: readBuildId(),
  };
}

let installed = false;

export function installWebVitals(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const route = routeTemplate(window.location.pathname);
  const device = deviceClass(window.innerWidth);
  const report = (metric: Metric) =>
    trackConsentedEvent('web_vital', vitalPayload(metric, route, device));
  onLCP(report);
  onINP(report);
  onCLS(report);
  onTTFB(report);
  installImagePerformance();
}

/** Bounded, consent-gated field samples. Never include image URLs or tokens. */
export function installImagePerformance(): () => void {
  let timings = 0;
  let failures = 0;
  const failed = new WeakSet<HTMLImageElement>();
  const context = () => ({
    route: routeTemplate(window.location.pathname),
    device: deviceClass(window.innerWidth),
    build: readBuildId(),
  });
  const onError = (event: Event) => {
    const image = event.target;
    if (
      !analyticsAllowed() ||
      !(image instanceof HTMLImageElement) ||
      !image.closest('main') ||
      failed.has(image) ||
      failures >= 5
    )
      return;
    failed.add(image);
    failures++;
    trackConsentedEvent('image_failure', {
      ...context(),
      priority: image.fetchPriority === 'high' ? 'high' : 'normal',
    });
  };
  document.addEventListener('error', onError, true);
  let observer: PerformanceObserver | undefined;
  if (
    typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes?.includes('resource')
  ) {
    observer = new PerformanceObserver((list) => {
      if (!analyticsAllowed()) return;
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        if (entry.initiatorType !== 'img' || entry.duration <= 0 || timings >= 10) continue;
        const image = Array.from(document.images).find(
          (img) => img.currentSrc === entry.name && img.closest('main'),
        );
        if (!image) continue;
        timings++;
        trackConsentedEvent('image_timing', {
          ...context(),
          ms: String(Math.round(entry.duration)),
          priority: image.fetchPriority === 'high' ? 'high' : 'normal',
        });
      }
      if (timings >= 10) observer?.disconnect();
    });
    observer.observe({ type: 'resource', buffered: true });
  }
  return () => {
    observer?.disconnect();
    document.removeEventListener('error', onError, true);
  };
}
