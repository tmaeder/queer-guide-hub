import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { shareMissingKeys } from '@/lib/e2ee/session';

/** How often a visible tab checks for devices waiting on a message key. */
export const SHARE_KEYS_INTERVAL_MS = 60_000;

/**
 * Hands message keys to participants' new devices from any page, so "this
 * device gets the key the next time another person in this conversation opens
 * Queer Guide" is true. Mounted once, in LayoutShell.
 * ponytail: polls once a minute while visible; a realtime signal on new
 * devices would make it instant if a minute's wait matters.
 */
export function useShareMessageKeys() {
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      shareMissingKeys(userId).catch((e) => console.error('E2EE key share failed:', e));
    };
    run();
    const id = window.setInterval(run, SHARE_KEYS_INTERVAL_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', run);
    };
  }, [userId]);
}
