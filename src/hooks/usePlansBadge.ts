/**
 * Badge for the Hub menu's Plans tab: booking emails that arrived without a
 * trip, minus the ones the user has already seen.
 *
 * `useInboxBadge` counts every open orphan reservation, which is right for
 * "is there anything to file". On the Plans tab that count never went down
 * when the user opened the tab, so the badge read as an unread indicator that
 * checking could not clear. This hook keeps the ids the user has seen (per
 * user, in localStorage) and counts only the rest, so the badge disappears
 * once the tab is opened and comes back only for a new reservation.
 */

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export const ORPHAN_IDS_KEY = (userId: string | undefined) => ['inbox-orphan-ids', userId] as const;

const storageKey = (userId: string) => `qg:plans-badge-seen:${userId}`;

function readSeen(userId: string | undefined): Set<string> {
  if (!userId || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function usePlansBadge(): { count: number; acknowledge: () => void } {
  const { user } = useAuth();
  const userId = user?.id;

  const { data: ids = [] } = useQuery({
    queryKey: ORPHAN_IDS_KEY(userId),
    enabled: !!userId,
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from('reservations')
        .select('id')
        .eq('user_id', userId!)
        .is('trip_id', null)
        .not('status', 'in', '("cancelled","completed")')
        .limit(200);
      if (error) return [];
      return (data ?? []).map((r) => String(r.id));
    },
  });

  const [seen, setSeen] = useState(() => ({ userId, ids: readSeen(userId) }));
  // A different account signed in: reload its own seen set.
  if (seen.userId !== userId) setSeen({ userId, ids: readSeen(userId) });

  const count = ids.filter((id) => !seen.ids.has(id)).length;

  const acknowledge = useCallback(() => {
    if (!userId || ids.length === 0) return;
    // Store only ids that are still open, so the list cannot grow forever.
    const next = new Set(ids);
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify([...next]));
    } catch {
      // Private mode or full storage: the badge still clears for this session.
    }
    setSeen({ userId, ids: next });
  }, [userId, ids]);

  return { count, acknowledge };
}
