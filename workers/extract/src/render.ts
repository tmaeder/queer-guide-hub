/**
 * Phase 4 — Cloudflare Browser Rendering path for JS-rendered (SPA) pages.
 *
 * deepcrawl has no headless browser, so SPAs that ship no SSR HTML defeat the
 * static fetch path. Here we render the page with the `BROWSER` binding
 * (puppeteer-core via @cloudflare/puppeteer), grab the settled DOM, and hand the
 * HTML string to the SAME cleaner the static path uses — deepcrawl never sees a
 * live browser, it only ever cleans an HTML string.
 *
 * Browser Rendering has a low per-account concurrent-session cap and per-session
 * duration limits, so this path is opt-in (render:true) and guarded by its own
 * circuit breaker (cf_browser_render) on the caller side. Not exercised by local
 * `wrangler dev` — verify against a deployed worker.
 */
import puppeteer from '@cloudflare/puppeteer';
import { assertPublicHttpUrl } from './ssrf';

const NAV_TIMEOUT_MS = 15_000;

export async function renderHtml(
  browserBinding: Fetcher,
  url: string,
  allowedHosts?: string[],
): Promise<{ html: string; finalUrl: string }> {
  const browser = await puppeteer.launch(browserBinding);
  try {
    const page = await browser.newPage();
    if (allowedHosts) {
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (request.isNavigationRequest()) {
          try {
            const target = assertPublicHttpUrl(request.url());
            if (
              target.protocol !== 'https:' ||
              target.username ||
              target.password ||
              target.port ||
              !allowedHosts.includes(target.hostname)
            )
              throw new Error('Unreviewed navigation');
          } catch {
            void request.abort().catch(() => undefined);
            return;
          }
        }
        void request.continue().catch(() => undefined);
      });
    }
    // Publisher analytics can keep the network busy indefinitely. Reviewed
    // evidence needs readable page content, rather than idle advertising.
    const response = await page.goto(url, {
      waitUntil: allowedHosts ? 'domcontentloaded' : 'networkidle0',
      timeout: NAV_TIMEOUT_MS,
    });
    if (allowedHosts && !response?.ok()) throw new Error('rendered publisher response unavailable');
    if (allowedHosts)
      await page.waitForFunction('(document.body?.innerText.length ?? 0) >= 200', {
        timeout: 5000,
      });
    const html = await page.content();
    const finalUrl = page.url() || url;
    await page.close();
    return { html, finalUrl };
  } finally {
    await browser.close();
  }
}
