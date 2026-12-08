/**
 * Imperative escape from a sensitive page: leave queer.guide at once for a
 * neutral site.
 *
 * WHAT THIS CAN AND CANNOT DO. A page may only rewrite history entries of its
 * own origin, and only the CURRENT one. Until 2026-12-08 this function called
 * `history.replaceState(null, '', 'https://weather.com/')`, which every browser
 * refuses (a cross-origin URL throws SecurityError); the error was swallowed,
 * so the comment that it "scrubs the back stack" was never true.
 *
 * What it does now:
 *  1. Rewrites the current entry to the site root, so the page being read
 *     (a chat, a dating profile, /help) is not the URL Back returns to.
 *  2. Replaces the current entry with the neutral site, so this tab's next
 *     Back skips the page entirely.
 * Earlier queer.guide entries in the same tab stay in history: no page can
 * remove them. The UI says so (`settings.security.quickExit.description`).
 */
export const NEUTRAL_URL = 'https://weather.com/';

export function performQuickExit(): void {
  try {
    // Same-origin, so this is allowed: the sensitive URL leaves the entry.
    window.history.replaceState(null, '', '/');
    document.title = '';
  } catch {
    // Non-fatal: leaving matters more than tidying.
  }
  window.location.replace(NEUTRAL_URL);
}

/** True when the member turned on Settings → Security → Quick exit. */
export function quickExitEnabled(privacy: unknown): boolean {
  return (
    !!privacy &&
    typeof privacy === 'object' &&
    (privacy as Record<string, unknown>).quick_exit === true
  );
}
