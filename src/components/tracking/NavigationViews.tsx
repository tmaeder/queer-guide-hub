import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { isAutomatedClient, isDoNotTrackEnabled } from '@/lib/analyticsConsent';
import { pageLabel } from '@/lib/analyticsPageLabel';
import { withoutLocale } from '@/lib/scrollBehavior';
import { trimTrailingSlashes } from '@/lib/trimTrailingSlashes';

export function NavigationViews() {
  const path = trimTrailingSlashes(withoutLocale(useLocation().pathname)) || '/';
  const action = useNavigationType();
  // Document requests are counted at the edge, including reloads and new tabs.
  const previous = useRef(path);
  useEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    if (
      action === 'REPLACE' ||
      /^\/admin(?:\/|$)/i.test(path) ||
      isAutomatedClient() ||
      isDoNotTrackEnabled()
    )
      return;

    // Only send a grouped label. No URL, visitor identifier, cookies or retries.
    void fetch('/api/navigation', {
      method: 'POST',
      credentials: 'omit',
      mode: 'same-origin',
      redirect: 'error',
      referrerPolicy: 'origin',
      keepalive: true,
      headers: { 'X-QG-Page': pageLabel(path) },
    }).catch(() => {});
  }, [path, action]);
  return null;
}
